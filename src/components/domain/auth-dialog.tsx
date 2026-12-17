'use client';

import { useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, Mail, ShieldCheck, UserRound } from 'lucide-react';
import type { AuthProvidersStatus } from '@/shared/api-contracts';
import { ApiClientError } from '@/components/providers/query-provider';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export type AuthDialogTab = 'login' | 'register';

export interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: AuthDialogTab;
  onTabChange: (tab: AuthDialogTab) => void;
  providers: AuthProvidersStatus;
  databaseState: 'ready' | 'not_configured';
  onSignIn: (input: { email: string; password: string }) => Promise<void>;
  onRegister: (input: { name?: string; email: string; password: string }) => Promise<void>;
}

export function AuthDialog({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  providers,
  databaseState,
  onSignIn,
  onRegister,
}: AuthDialogProps) {
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [registerName, setRegisterName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isUnavailable = databaseState === 'not_configured' || (!providers.credentials && !providers.google);

  function resetTransientState() {
    setErrorMessage(null);
    setSubmitting(false);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      resetTransientState();
      setLoginPassword('');
      setRegisterPassword('');
    }
    onOpenChange(nextOpen);
  }

  function handleTabChange(next: string) {
    setErrorMessage(null);
    onTabChange(next === 'register' ? 'register' : 'login');
  }

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const email = loginEmail.trim();
    if (!email || !email.includes('@')) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }
    if (!loginPassword) {
      setErrorMessage('Informe sua senha para entrar.');
      return;
    }

    setSubmitting(true);
    try {
      await onSignIn({ email, password: loginPassword });
      setLoginPassword('');
      onOpenChange(false);
    } catch (err: unknown) {
      if (err instanceof ApiClientError || err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Não foi possível autenticar agora. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = registerName.trim();
    const email = registerEmail.trim();

    if (trimmedName.length > 0 && trimmedName.length < 2) {
      setErrorMessage('O nome deve ter pelo menos 2 caracteres ou ficar em branco.');
      return;
    }
    if (!email || !email.includes('@')) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }
    if (registerPassword.trim().length < 8) {
      setErrorMessage('A senha deve ter no mínimo 8 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      await onRegister({
        ...(trimmedName.length >= 2 ? { name: trimmedName } : {}),
        email,
        password: registerPassword,
      });
      setRegisterPassword('');
      onOpenChange(false);
    } catch (err: unknown) {
      if (err instanceof ApiClientError || err instanceof Error) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Não foi possível criar sua conta agora. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md" aria-describedby="rpm-auth-dialog-desc">
        <DialogHeader>
          <DialogTitle>Conta pessoal RPM</DialogTitle>
          <DialogDescription id="rpm-auth-dialog-desc">
            Entre ou crie uma conta opcional para sincronizar favoritos e gerenciar sua garagem
            privada.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-4">
          {isUnavailable ? (
            <div
              role="status"
              className="rounded-[12px] border border-[#F0B454]/30 bg-[#1B1710] px-3.5 py-3 text-xs text-[#E6C792] leading-relaxed"
            >
              A autenticação por conta requer conexão ativa com o PostgreSQL neste ambiente. O
              catálogo, comparador, mercado FIPE e simuladores continuam abertos no modo visitante.
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[#F27482]/35 bg-[#1B1215] px-3.5 py-3 text-xs text-[#F9C6CE]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F27482]" aria-hidden="true" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          ) : null}

          {providers.google ? (
            <div className="space-y-3">
              <a
                href="/api/v1/auth/google"
                className="flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-white/[0.14] bg-[#16191F] px-4 text-[13px] font-medium text-[#F2F1F0] transition-colors duration-[170ms] hover:border-white/[0.28] hover:bg-[#1E222B]"
              >
                <span>Continuar com Google</span>
              </a>
              <div className="relative flex items-center justify-center">
                <div className="h-px w-full bg-white/[0.08]" />
                <span className="absolute bg-[#111316] px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#969AA3]">
                  ou e-mail e senha
                </span>
              </div>
            </div>
          ) : null}

          <Tabs value={activeTab} onValueChange={handleTabChange}>
            <TabsList aria-label="Modo de autenticação">
              <TabsTrigger value="login">Entrar</TabsTrigger>
              <TabsTrigger value="register">Criar conta</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <form onSubmit={handleLoginSubmit} className="space-y-3.5" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="rpm-login-email"
                    className="block text-xs font-medium text-[#D0D3DA]"
                  >
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#969AA3]"
                      aria-hidden="true"
                    />
                    <input
                      id="rpm-login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={isUnavailable || submitting}
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="voce@exemplo.com"
                      className="h-10 w-full rounded-[10px] border border-white/[0.12] bg-[#14171C] pl-9 pr-3 text-sm text-[#F2F1F0] placeholder:text-[#7E828C] focus:border-[#DC7387]/70 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="rpm-login-password"
                    className="block text-xs font-medium text-[#D0D3DA]"
                  >
                    Senha
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#969AA3]"
                      aria-hidden="true"
                    />
                    <input
                      id="rpm-login-password"
                      name="password"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      disabled={isUnavailable || submitting}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Sua senha"
                      className="h-10 w-full rounded-[10px] border border-white/[0.12] bg-[#14171C] pl-9 pr-10 text-sm text-[#F2F1F0] placeholder:text-[#7E828C] focus:border-[#DC7387]/70 focus:outline-none disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[#A5A9B1] hover:bg-white/[0.06] hover:text-[#F2F1F0] cursor-pointer"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={submitting}
                  disabled={isUnavailable}
                  className="w-full"
                >
                  Entrar na minha conta
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register">
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="rpm-register-name"
                    className="block text-xs font-medium text-[#D0D3DA]"
                  >
                    Nome <span className="font-normal text-[#969AA3]">(opcional)</span>
                  </label>
                  <div className="relative">
                    <UserRound
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#969AA3]"
                      aria-hidden="true"
                    />
                    <input
                      id="rpm-register-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      disabled={isUnavailable || submitting}
                      value={registerName}
                      onChange={(e) => setRegisterName(e.target.value)}
                      placeholder="Como prefere ser chamado"
                      className="h-10 w-full rounded-[10px] border border-white/[0.12] bg-[#14171C] pl-9 pr-3 text-sm text-[#F2F1F0] placeholder:text-[#7E828C] focus:border-[#DC7387]/70 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="rpm-register-email"
                    className="block text-xs font-medium text-[#D0D3DA]"
                  >
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#969AA3]"
                      aria-hidden="true"
                    />
                    <input
                      id="rpm-register-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={isUnavailable || submitting}
                      value={registerEmail}
                      onChange={(e) => setRegisterEmail(e.target.value)}
                      placeholder="voce@exemplo.com"
                      className="h-10 w-full rounded-[10px] border border-white/[0.12] bg-[#14171C] pl-9 pr-3 text-sm text-[#F2F1F0] placeholder:text-[#7E828C] focus:border-[#DC7387]/70 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="rpm-register-password"
                    className="block text-xs font-medium text-[#D0D3DA]"
                  >
                    Senha
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#969AA3]"
                      aria-hidden="true"
                    />
                    <input
                      id="rpm-register-password"
                      name="password"
                      type={showRegisterPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      maxLength={128}
                      disabled={isUnavailable || submitting}
                      value={registerPassword}
                      onChange={(e) => setRegisterPassword(e.target.value)}
                      placeholder="Mínimo de 8 caracteres"
                      className="h-10 w-full rounded-[10px] border border-white/[0.12] bg-[#14171C] pl-9 pr-10 text-sm text-[#F2F1F0] placeholder:text-[#7E828C] focus:border-[#DC7387]/70 focus:outline-none disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegisterPassword((prev) => !prev)}
                      aria-label={showRegisterPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[#A5A9B1] hover:bg-white/[0.06] hover:text-[#F2F1F0] cursor-pointer"
                    >
                      {showRegisterPassword ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#969AA3]">
                    Use ao menos 8 caracteres. A senha é protegida com hash criptográfico no
                    servidor.
                  </p>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={submitting}
                  disabled={isUnavailable}
                  className="w-full"
                >
                  Criar conta gratuita
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          <div className="flex items-start gap-2 rounded-[11px] border border-white/[0.07] bg-[#0D0F13] px-3 py-2.5 text-[11px] text-[#A5A9B1]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4ADE80]" aria-hidden="true" />
            <p className="leading-relaxed">
              Coleta mínima LGPD: o RPM nunca pede placa, Renavam ou CPF. Você pode exportar seu
              histórico em JSON ou excluir sua conta a qualquer momento.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
