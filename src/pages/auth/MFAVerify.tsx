import { useEffect, useState } from "react";
import { ShieldCheck, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

import Logo from "@/components/Logo";
import PreferenceToggles from "@/components/PreferenceToggles";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { roleHome } from "@/lib/auth";

const MFAVerify = () => {
  const navigate = useNavigate();

  const [factorId, setFactorId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [code, setCode] = useState("");

  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    const createChallenge = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session?.user?.email) {
          navigate("/login", { replace: true });
          return;
        }

        const { data: assurance } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

        if (assurance?.currentLevel === "aal2") {
          const { data: profile } = await supabase
            .from("users")
            .select("role")
            .eq("email", session.user.email)
            .maybeSingle();

          const destination = roleHome(
            (profile?.role ??
              "project_engineer") as Parameters<
              typeof roleHome
            >[0]
          );

          navigate(destination, { replace: true });

          return;
        }

        const { data: factorsData, error: factorsError } =
          await supabase.auth.mfa.listFactors();

        if (factorsError) {
          toast.error(
            factorsError.message ||
              "Failed to load 2FA factors"
          );

          setLoading(false);

          return;
        }

        const verifiedFactor = factorsData?.totp?.find(
          (factor) => factor.status === "verified"
        );

        if (!verifiedFactor) {
          navigate("/mfa-setup", { replace: true });
          return;
        }

        const {
          data: challengeData,
          error: challengeError,
        } = await supabase.auth.mfa.challenge({
          factorId: verifiedFactor.id,
        });

        if (challengeError || !challengeData) {
          toast.error(
            challengeError?.message ||
              "Failed to create 2FA challenge"
          );

          setLoading(false);

          return;
        }

        setFactorId(verifiedFactor.id);
        setChallengeId(challengeData.id);

        setLoading(false);
      } catch (error) {
        console.error(error);

        toast.error(
          "Something went wrong during verification setup"
        );

        setLoading(false);
      }
    };

    void createChallenge();
  }, [navigate]);

  const handleVerify = async (
    event: React.FormEvent
  ) => {
    event.preventDefault();

    if (!code.trim()) {
      toast.error("Enter the 6-digit code");
      return;
    }

    setVerifying(true);

    const { error } = await supabase.auth.mfa.verify({
      factorId,
      challengeId,
      code: code.trim(),
    });

    if (error) {
      setVerifying(false);

      toast.error(
        error.message || "Invalid verification code"
      );

      return;
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      setVerifying(false);

      navigate("/login", { replace: true });

      return;
    }

    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("email", user.email)
      .maybeSingle();

    toast.success("2FA verified successfully");

    const destination = roleHome(
      (profile?.role ??
        "project_engineer") as Parameters<
        typeof roleHome
      >[0]
    );

    setVerifying(false);

    navigate(destination, { replace: true });
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background p-6">
      <div className="absolute end-4 top-4">
        <PreferenceToggles />
      </div>

      <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 shadow-card">
        <div className="mb-8">
          <Logo />
        </div>

        <div className="mb-2 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-accent" />

          <h1 className="font-display text-2xl font-bold">
            Verify Your Identity
          </h1>
        </div>

        <p className="mb-6 text-sm text-muted-foreground">
          Enter the 6-digit code from your
          authenticator app to continue.
        </p>

        {loading ? (
          <div className="py-12 text-center text-muted-foreground">
            <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" />

            Preparing verification...
          </div>
        ) : (
          <form
            onSubmit={handleVerify}
            className="space-y-5"
          >
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Authentication Code
              </label>

              <Input
                value={code}
                onChange={(event) =>
                  setCode(event.target.value)
                }
                placeholder="Enter 6-digit code"
                inputMode="numeric"
                maxLength={6}
                className="h-12 rounded-2xl text-center tracking-[0.4em]"
              />
            </div>

            <Button
              type="submit"
              disabled={verifying}
              className="h-12 w-full rounded-full bg-gradient-accent text-accent-foreground"
            >
              {verifying && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}

              Verify & Continue
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};

export default MFAVerify;

