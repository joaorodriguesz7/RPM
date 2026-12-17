import { z } from 'zod';
import type { AuthUser, UserRole } from '@/shared/api-contracts';

export const CREDENTIALS_PROVIDER = 'credentials' as const;
export const GOOGLE_PROVIDER = 'google' as const;
export const OAUTH_GOOGLE_IDENTIFIER_PREFIX = 'oauth:google:' as const;

export const ALLOWED_USER_ROLES = ['user', 'curator', 'admin'] as const;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeUserRole(raw: string): UserRole {
  return (ALLOWED_USER_ROLES as readonly string[]).includes(raw) ? (raw as UserRole) : 'user';
}

const EmailSchema = z
  .string({ error: 'Informe um endereço de e-mail válido.' })
  .trim()
  .min(5, 'E-mail inválido.')
  .max(254, 'E-mail excede o tamanho máximo permitido.')
  .email('Informe um endereço de e-mail válido.');

export const RegisterRequestSchema = z.strictObject({
  name: z
    .string({ error: 'Nome deve ser uma string.' })
    .trim()
    .min(2, 'Nome deve ter entre 2 e 80 caracteres.')
    .max(80, 'Nome deve ter no máximo 80 caracteres.')
    .optional(),
  email: EmailSchema,
  password: z
    .string({ error: 'Informe uma senha.' })
    .min(8, 'A senha deve ter pelo menos 8 caracteres.')
    .max(128, 'A senha deve ter no máximo 128 caracteres.')
    .refine((value) => value.trim().length >= 8, {
      message: 'A senha não pode consistir apenas em espaços em branco.',
    }),
});

export type RegisterRequestInput = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.strictObject({
  email: EmailSchema,
  password: z
    .string({ error: 'Informe sua senha.' })
    .min(1, 'Informe sua senha.')
    .max(128, 'A senha excede o tamanho máximo permitido.'),
});

export type LoginRequestInput = z.infer<typeof LoginRequestSchema>;

export const DeleteAccountRequestSchema = z.strictObject({
  confirm: z.literal('EXCLUIR', {
    error: 'Para confirmar a exclusão permanente da conta, envie { confirm: "EXCLUIR" }.',
  }),
});

export type DeleteAccountRequestInput = z.infer<typeof DeleteAccountRequestSchema>;

export const GoogleUserInfoSchema = z.object({
  sub: z.string().trim().min(1).max(255),
  email: EmailSchema,
  email_verified: z.boolean(),
  name: z.string().trim().min(1).max(120).optional(),
  picture: z
    .string()
    .trim()
    .url()
    .refine((val) => val.startsWith('https://'), 'URL de avatar deve usar HTTPS.')
    .optional(),
});

export interface IdentityUserRecord {
  id: string;
  name: string | null;
  email: string;
  emailVerified: Date | null;
  image: string | null;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface CredentialsAccountRecord {
  userId: string;
  normalizedEmail: string;
  passwordHash: string;
}

export interface SessionWithUserRecord {
  sessionTokenHash: string;
  userId: string;
  expires: Date;
  user: IdentityUserRecord;
}

export interface VerificationTokenRecord {
  identifier: string;
  token: string;
  expires: Date;
}

export interface IdentityRepository {
  findUserById(userId: string): Promise<IdentityUserRecord | null>;
  findUserByEmail(normalizedEmail: string): Promise<IdentityUserRecord | null>;
  findCredentialsAccount(normalizedEmail: string): Promise<CredentialsAccountRecord | null>;
  createUserWithCredentials(input: {
    email: string;
    name: string | null;
    passwordHash: string;
  }): Promise<IdentityUserRecord>;
  upsertGoogleUser(input: {
    googleSub: string;
    email: string;
    name: string | null;
    image: string | null;
    emailVerifiedAt: Date;
  }): Promise<IdentityUserRecord>;
  createSession(input: { sessionTokenHash: string; userId: string; expires: Date }): Promise<void>;
  findSessionWithUser(sessionTokenHash: string): Promise<SessionWithUserRecord | null>;
  deleteSession(sessionTokenHash: string): Promise<void>;
  saveVerificationToken(input: VerificationTokenRecord): Promise<void>;
  consumeVerificationTokenByIdentifier(identifier: string): Promise<VerificationTokenRecord | null>;
  deleteUserById(userId: string): Promise<boolean>;
}

export function toPublicAuthUser(record: IdentityUserRecord): AuthUser {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    image: record.image,
    role: record.role,
    createdAt: record.createdAt.toISOString(),
  };
}
