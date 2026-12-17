import { isDatabaseConfigured } from '@/infrastructure/db/client';
import type {
  AuthProvidersStatus,
  AuthSessionResponse,
  AuthUser,
} from '@/shared/api-contracts';
import { DomainError, type FieldError } from '@/shared/errors';
import {
  DeleteAccountRequestSchema,
  GoogleUserInfoSchema,
  LoginRequestSchema,
  OAUTH_GOOGLE_IDENTIFIER_PREFIX,
  RegisterRequestSchema,
  normalizeEmail,
  toPublicAuthUser,
  type IdentityRepository,
} from '../domain/auth-contracts';
import { hashPassword, verifyPasswordTimingSafe } from '../domain/password';
import {
  DrizzleIdentityRepository,
  OAUTH_STATE_TTL_SECONDS,
  SESSION_TTL_SECONDS,
  computePkceS256Challenge,
  constantTimeEqualStrings,
  enforceEmailAuthRateLimit,
  generateOpaqueToken,
  hashOpaqueToken,
  readSessionTokenFromRequest,
} from '../infrastructure/session-store';

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export interface AuthServiceDependencies {
  repository: IdentityRepository;
  isDbConfigured: () => boolean;
  now?: () => Date;
  getGoogleOAuthConfig?: () => GoogleOAuthConfig | null;
  fetchFn?: typeof fetch;
}

export interface AuthenticatedContext {
  user: AuthUser;
  sessionTokenHash: string;
}

function defaultGetGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = process.env.AUTH_GOOGLE_ID?.trim();
  const clientSecret = process.env.AUTH_GOOGLE_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return null;
  }
  return { clientId, clientSecret };
}

function resolveOAuthCallbackUrl(fallbackOrigin: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.origin}/api/v1/auth/google/callback`;
      }
    } catch {
      // Fallback to request origin
    }
  }
  const parsedFallback = new URL(fallbackOrigin);
  return `${parsedFallback.origin}/api/v1/auth/google/callback`;
}

function zodIssuesToFieldErrors(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
  defaultField: string,
): FieldError[] {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : defaultField,
    message: issue.message,
  }));
}

export class AuthService {
  private readonly repository: IdentityRepository;
  private readonly isDbConfigured: () => boolean;
  private readonly now: () => Date;
  private readonly getGoogleOAuthConfig: () => GoogleOAuthConfig | null;
  private readonly fetchFn: typeof fetch;

  constructor(deps: AuthServiceDependencies) {
    this.repository = deps.repository;
    this.isDbConfigured = deps.isDbConfigured;
    this.now = deps.now ?? (() => new Date());
    this.getGoogleOAuthConfig = deps.getGoogleOAuthConfig ?? defaultGetGoogleOAuthConfig;
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  getProvidersStatus(): AuthProvidersStatus {
    const dbReady = this.isDbConfigured();
    if (!dbReady) {
      return { credentials: false, google: false };
    }
    return {
      credentials: true,
      google: Boolean(this.getGoogleOAuthConfig()),
    };
  }

  private assertDatabaseConfigured(): void {
    if (!this.isDbConfigured()) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
        503,
      );
    }
  }

  private async issueRotatedSession(
    userId: string,
    existingRawSessionToken?: string | null,
  ): Promise<string> {
    if (existingRawSessionToken) {
      const oldHash = hashOpaqueToken(existingRawSessionToken);
      await this.repository.deleteSession(oldHash).catch(() => undefined);
    }

    const rawSessionToken = generateOpaqueToken(32);
    const sessionTokenHash = hashOpaqueToken(rawSessionToken);
    const expires = new Date(this.now().getTime() + SESSION_TTL_SECONDS * 1000);

    await this.repository.createSession({
      sessionTokenHash,
      userId,
      expires,
    });

    return rawSessionToken;
  }

  async resolveSessionFromRequest(request: Request): Promise<AuthenticatedContext | null> {
    if (!this.isDbConfigured()) {
      return null;
    }

    const rawToken = readSessionTokenFromRequest(request);
    if (!rawToken) {
      return null;
    }

    const sessionTokenHash = hashOpaqueToken(rawToken);
    const record = await this.repository.findSessionWithUser(sessionTokenHash);
    if (!record) {
      return null;
    }

    if (record.expires.getTime() <= this.now().getTime()) {
      await this.repository.deleteSession(sessionTokenHash).catch(() => undefined);
      return null;
    }

    return {
      user: toPublicAuthUser(record.user),
      sessionTokenHash,
    };
  }

  async requireAuthenticatedUser(request: Request): Promise<AuthenticatedContext> {
    this.assertDatabaseConfigured();

    const context = await this.resolveSessionFromRequest(request);
    if (!context) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Autenticação necessária para acessar sua conta e garagem pessoal.',
        401,
      );
    }

    return context;
  }

  async getSessionResponse(request: Request, requestId: string): Promise<AuthSessionResponse> {
    const generatedAt = this.now().toISOString();

    if (!this.isDbConfigured()) {
      return {
        data: {
          authenticated: false,
          user: null,
          providers: { credentials: false, google: false },
          databaseState: 'not_configured',
        },
        meta: {
          requestId,
          generatedAt,
        },
      };
    }

    const providers = this.getProvidersStatus();
    const session = await this.resolveSessionFromRequest(request);

    return {
      data: {
        authenticated: Boolean(session),
        user: session?.user ?? null,
        providers,
        databaseState: 'ready',
      },
      meta: {
        requestId,
        generatedAt,
      },
    };
  }

  async register(
    rawBody: unknown,
    requestId: string,
    existingRawSessionToken?: string | null,
  ): Promise<{ response: AuthSessionResponse; rawSessionToken: string }> {
    this.assertDatabaseConfigured();

    const parsed = RegisterRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de cadastro inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const normalizedEmail = normalizeEmail(parsed.data.email);
    const existingUser = await this.repository.findUserByEmail(normalizedEmail);
    if (existingUser) {
      throw new DomainError(
        'CONFLICT',
        'Já existe uma conta cadastrada com este e-mail.',
        409,
        [{ field: 'email', message: 'Este e-mail já está em uso.' }],
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const createdUser = await this.repository.createUserWithCredentials({
      email: normalizedEmail,
      name: parsed.data.name ?? null,
      passwordHash,
    });

    const rawSessionToken = await this.issueRotatedSession(
      createdUser.id,
      existingRawSessionToken,
    );

    const response: AuthSessionResponse = {
      data: {
        authenticated: true,
        user: toPublicAuthUser(createdUser),
        providers: this.getProvidersStatus(),
        databaseState: 'ready',
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };

    return { response, rawSessionToken };
  }

  async login(
    rawBody: unknown,
    requestId: string,
    existingRawSessionToken?: string | null,
  ): Promise<{ response: AuthSessionResponse; rawSessionToken: string }> {
    this.assertDatabaseConfigured();

    const parsed = LoginRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de autenticação inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const normalizedEmail = normalizeEmail(parsed.data.email);
    enforceEmailAuthRateLimit(normalizedEmail, 'login');
    const credentialsAccount = await this.repository.findCredentialsAccount(normalizedEmail);

    // Always execute full scrypt verification even if the account does not exist
    // to prevent timing-based account enumeration.
    const passwordMatches = await verifyPasswordTimingSafe(
      parsed.data.password,
      credentialsAccount?.passwordHash ?? null,
    );

    if (!credentialsAccount || !passwordMatches) {
      throw new DomainError('UNAUTHORIZED', 'E-mail ou senha inválidos.', 401);
    }

    const user = await this.repository.findUserById(credentialsAccount.userId);
    if (!user) {
      throw new DomainError('UNAUTHORIZED', 'E-mail ou senha inválidos.', 401);
    }

    const rawSessionToken = await this.issueRotatedSession(user.id, existingRawSessionToken);

    const response: AuthSessionResponse = {
      data: {
        authenticated: true,
        user: toPublicAuthUser(user),
        providers: this.getProvidersStatus(),
        databaseState: 'ready',
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };

    return { response, rawSessionToken };
  }

  async logout(
    request: Request,
    requestId: string,
  ): Promise<{ data: { loggedOut: true }; meta: { requestId: string; generatedAt: string } }> {
    if (this.isDbConfigured()) {
      const rawToken = readSessionTokenFromRequest(request);
      if (rawToken) {
        const sessionTokenHash = hashOpaqueToken(rawToken);
        await this.repository.deleteSession(sessionTokenHash).catch(() => undefined);
      }
    }

    return {
      data: { loggedOut: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async initiateGoogleOAuth(
    requestOrigin: string,
  ): Promise<{ authorizationUrl: string; stateHash: string }> {
    this.assertDatabaseConfigured();
    const googleConfig = this.getGoogleOAuthConfig();
    if (!googleConfig) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        'Autenticação com Google OAuth não está configurada neste ambiente.',
        503,
      );
    }

    const state = generateOpaqueToken(24);
    const codeVerifier = generateOpaqueToken(32);
    const codeChallenge = computePkceS256Challenge(codeVerifier);
    const stateHash = hashOpaqueToken(state);
    const expires = new Date(this.now().getTime() + OAUTH_STATE_TTL_SECONDS * 1000);

    await this.repository.saveVerificationToken({
      identifier: `${OAUTH_GOOGLE_IDENTIFIER_PREFIX}${stateHash}`,
      token: codeVerifier,
      expires,
    });

    const redirectUri = resolveOAuthCallbackUrl(requestOrigin);
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', googleConfig.clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('prompt', 'select_account');

    return {
      authorizationUrl: authUrl.toString(),
      stateHash,
    };
  }

  async completeGoogleOAuth(params: {
    code: string;
    state: string;
    stateCookieHash: string | null;
    requestOrigin: string;
    existingRawSessionToken?: string | null;
  }): Promise<{ user: AuthUser; rawSessionToken: string }> {
    this.assertDatabaseConfigured();
    const googleConfig = this.getGoogleOAuthConfig();
    if (!googleConfig) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        'Autenticação com Google OAuth não está configurada neste ambiente.',
        503,
      );
    }

    const trimmedCode = params.code.trim();
    const trimmedState = params.state.trim();
    if (!trimmedCode || !trimmedState || trimmedCode.length > 2048 || trimmedState.length > 256) {
      throw new DomainError('VALIDATION_ERROR', 'Parâmetros de retorno OAuth inválidos.', 400);
    }

    const expectedStateHash = hashOpaqueToken(trimmedState);
    if (
      !params.stateCookieHash ||
      !constantTimeEqualStrings(params.stateCookieHash, expectedStateHash)
    ) {
      throw new DomainError(
        'FORBIDDEN',
        'Estado OAuth inválido ou ausente (CSRF_REJECTED).',
        403,
      );
    }

    const storedToken = await this.repository.consumeVerificationTokenByIdentifier(
      `${OAUTH_GOOGLE_IDENTIFIER_PREFIX}${expectedStateHash}`,
    );

    if (!storedToken || storedToken.expires.getTime() <= this.now().getTime()) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Sessão de autenticação Google expirada ou já utilizada. Tente novamente.',
        401,
      );
    }

    const redirectUri = resolveOAuthCallbackUrl(params.requestOrigin);
    const tokenParams = new URLSearchParams({
      code: trimmedCode,
      client_id: googleConfig.clientId,
      client_secret: googleConfig.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: storedToken.token,
    });

    const tokenResponse = await this.fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: tokenParams.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenResponse.ok) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Não foi possível concluir a autenticação com o provedor Google.',
        401,
      );
    }

    const tokenJson = (await tokenResponse.json().catch(() => null)) as {
      access_token?: unknown;
    } | null;

    if (!tokenJson || typeof tokenJson.access_token !== 'string' || tokenJson.access_token.length === 0) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Resposta inválida do provedor Google ao validar o código OAuth.',
        401,
      );
    }

    const userInfoResponse = await this.fetchFn('https://openidconnect.googleapis.com/v1/userinfo', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!userInfoResponse.ok) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Não foi possível obter os dados verificados da conta Google.',
        401,
      );
    }

    const rawUserInfo: unknown = await userInfoResponse.json().catch(() => null);
    const parsedUserInfo = GoogleUserInfoSchema.safeParse(rawUserInfo);
    if (!parsedUserInfo.success) {
      throw new DomainError(
        'UNAUTHORIZED',
        'Perfil retornado pelo Google OAuth não atende aos critérios de validação.',
        401,
      );
    }

    if (!parsedUserInfo.data.email_verified) {
      throw new DomainError(
        'FORBIDDEN',
        'Sua conta Google precisa ter o endereço de e-mail verificado para acessar o RPM.',
        403,
      );
    }

    const user = await this.repository.upsertGoogleUser({
      googleSub: parsedUserInfo.data.sub,
      email: normalizeEmail(parsedUserInfo.data.email),
      name: parsedUserInfo.data.name ?? null,
      image: parsedUserInfo.data.picture ?? null,
      emailVerifiedAt: this.now(),
    });

    const rawSessionToken = await this.issueRotatedSession(
      user.id,
      params.existingRawSessionToken,
    );

    return {
      user: toPublicAuthUser(user),
      rawSessionToken,
    };
  }

  async deleteAccount(
    userId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{ data: { deleted: true }; meta: { requestId: string; generatedAt: string } }> {
    this.assertDatabaseConfigured();

    const parsed = DeleteAccountRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Confirmação de exclusão inválida.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'confirm'),
      );
    }

    const deleted = await this.repository.deleteUserById(userId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Conta de usuário não encontrada.', 404);
    }

    return {
      data: { deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }
}

export function createAuthService(overrides?: Partial<AuthServiceDependencies>): AuthService {
  return new AuthService({
    repository: overrides?.repository ?? new DrizzleIdentityRepository(),
    isDbConfigured: overrides?.isDbConfigured ?? isDatabaseConfigured,
    now: overrides?.now,
    getGoogleOAuthConfig: overrides?.getGoogleOAuthConfig,
    fetchFn: overrides?.fetchFn,
  });
}

let activeAuthService: AuthService = createAuthService();

export function getAuthService(): AuthService {
  return activeAuthService;
}

/**
 * Allows tests to inject an isolated in-memory AuthService without modifying production defaults.
 */
export function setAuthServiceForTesting(service: AuthService | null): void {
  activeAuthService = service ?? createAuthService();
}
