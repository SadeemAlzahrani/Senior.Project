import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck, Loader2 } from "lucide-react";

import Logo from "@/components/Logo";
import PreferenceToggles from "@/components/PreferenceToggles";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { roleHome } from "@/lib/auth";

const MFASetup = () => {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);

  const [qrCode, setQrCode] = useState("");
  const [factorId, setFactorId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [code, setCode] = useState("");

  useEffect(() => {
    const setupMFA = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session?.user?.email) {
          navigate("/login", { replace: true });
          return;
        }

        const { data: factorsData } =
          await supabase.auth.mfa.listFactors();

        const verifiedFactor = factorsData?.totp?.find(
          (factor) => factor.status === "verified"
        );

        if (verifiedFactor) {
          navigate("/mfa-verify", { replace: true });
          return;
        }

        const unverifiedFactors =
          factorsData?.totp?.filter(
            (factor) => factor.status !== "verified"
          ) ?? [];

        for (const factor of unverifiedFactors) {
          await supabase.auth.mfa.unenroll({
            factorId: factor.id,
          });
        }

        const { data: enrollData, error: enrollError } =
          await supabase.auth.mfa.enroll({
            factorType: "totp",
            friendlyName: `Bunyan AI Authenticator ${Date.now()}`,
          });

        if (enrollError || !enrollData) {
          toast.error(
            enrollError?.message || "Failed to start 2FA setup"
          );

          setLoading(false);
          return;
        }

        const { data: challengeData, error: challengeError } =
          await supabase.auth.mfa.challenge({
            factorId: enrollData.id,
          });

        if (challengeError || !challengeData) {
          toast.error(
            challengeError?.message || "Failed to create challenge"
          );

          setLoading(false);
          return;
        }

        setFactorId(enrollData.id);

        setQrCode(
          decodeURIComponent(
            enrollData.totp.qr_code.replace(
              "data:image/svg+xml;utf8,",
              ""
            )
          )
        );

        setChallengeId(challengeData.id);

        setLoading(false);
      } catch (error) {
        console.error(error);

        toast.error(
          "Something went wrong while setting up 2FA"
        );

        setLoading(false);
      }
    };

    void setupMFA();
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

    const destination = roleHome(
      (profile?.role ??
        "project_engineer") as Parameters<
        typeof roleHome
      >[0]
    );

    toast.success(
      "2FA has been enabled successfully"
    );

    setVerifying(false);

    navigate(destination, {
      replace: true,
    });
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

        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-accent" />

          <h1 className="font-display text-2xl font-bold">
            Set up Two-Factor Authentication
          </h1>
        </div>

        <p className="mb-6 text-sm leading-6 text-muted-foreground">
          Scan the QR code using Google Authenticator
          or Microsoft Authenticator, then enter the
          6-digit verification code.
        </p>

        {loading ? (
          <div className="py-12 text-center text-muted-foreground">
            <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" />

            Preparing 2FA setup...
          </div>
        ) : (
          <form
            onSubmit={handleVerify}
            className="space-y-6"
          >
            <div className="flex justify-center rounded-3xl border border-border bg-white p-6">
              <div
                className="overflow-hidden rounded-2xl"
                dangerouslySetInnerHTML={{
                  __html: qrCode,
                }}
              />
            </div>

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

export default MFASetup;

