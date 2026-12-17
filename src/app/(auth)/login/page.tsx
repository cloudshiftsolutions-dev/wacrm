"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ssoNextPath } from "@/lib/genesis/sso";
import { PasswordInput } from "@/components/auth/password-input";
import {
  AuthShell,
  authButtonClass,
  authInputClass,
} from "@/components/auth/auth-shell";

// `useSearchParams` opts the component out of static prerendering
// unless it sits under a Suspense boundary. We split the form into
// a child component so the outer page can prerender the chrome
// (background, card frame) while the form hydrates with the query
// string on the client.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const searchParams = useSearchParams();
  // Forwarded from `/join/<token>` when the visitor already has an
  // account. After a successful sign-in we send them to the join
  // page to accept rather than to /dashboard.
  const inviteToken = searchParams.get("invite");
  // Set when the Genesis app sent someone here to sign in with Closer:
  // after signing in they go back through the hand-off route. Nothing
  // else is accepted as a destination.
  const ssoNext = ssoNextPath(searchParams.get("next"));
  const t = useTranslations("LoginPage");
  // Set by /auth/callback when an emailed link (confirmation, password
  // reset) could not be turned into a session — see src/lib/auth/callback.ts.
  const linkError = searchParams.get("error");
  const linkErrorMessage =
    linkError === "link_expired"
      ? t("linkExpired")
      : linkError === "link_invalid"
        ? t("linkInvalid")
        : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    // Full-page navigation (not router.push) so the browser issues a
    // fresh top-level request that carries the just-written Supabase
    // auth cookies to the middleware gating /dashboard. A soft
    // client-side navigation can reach the protected route before the
    // server observes the new session, so the middleware bounces it
    // back to /login — which looks like the page "just refreshing"
    // instead of signing in (issue #365). Mirrors the deliberate full
    // reload the invite-accept flow already uses in join/[token].
    const destination = ssoNext
      ? ssoNext
      : inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : "/dashboard";
    window.location.href = destination;
  };

  return (
    <AuthShell
      title={inviteToken ? t('titleAccept') : t('titleWelcome')}
      description={inviteToken ? t('descAccept') : t('descWelcome')}
      footer={
        <>
          {t('noAccount')}{" "}
          <Link
            href={
              inviteToken
                ? `/signup?invite=${encodeURIComponent(inviteToken)}`
                : "/signup"
            }
            className="font-semibold text-foreground underline underline-offset-4 hover:text-primary"
          >
            {t('createAccount')}
          </Link>
        </>
      }
    >
      <form onSubmit={handleLogin} className="flex flex-col gap-5">
        {linkErrorMessage && !error && (
          <div role="status" className="rounded-lg border border-status-warning/40 bg-warn-soft px-4 py-3 text-sm text-foreground">
            {linkErrorMessage}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="email">
            {t('emailLabel')}
          </Label>
          <Input
            id="email"
            name="email"
            autoComplete="email"
            type="email"
            placeholder={t('emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className={authInputClass}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="password">
            {t('passwordLabel')}
          </Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder={t('passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className={authInputClass}
          />
          {/* Below the input so Tab goes email -> password -> link. */}
          <Link
            href="/forgot-password"
            className="self-end text-sm text-muted-foreground underline underline-offset-4 hover:text-primary"
          >
            {t('forgotPassword')}
          </Link>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className={authButtonClass}
        >
          {loading ? t('signingIn') : t('signIn')}
        </Button>
      </form>
    </AuthShell>
  );
}
