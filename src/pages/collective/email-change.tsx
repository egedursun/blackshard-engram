import { useState } from "react";
import { AtSign, Loader2, Mail, MailCheck } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InlineError } from "@/components/ui/inline-error";
import { CodeStep, FieldLabel } from "./email-code";

export function EmailChange() {
  const E = t.collective.emailChange;
  const [stage, setStage] = useState<"idle" | "code" | "done">("idle");
  const [email, setEmail] = useState("");
  const action = useAction();

  async function send() {
    if (await action.run(() => api.collectiveEmailChangeStart())) setStage("code");
  }

  if (stage === "done") {
    return (
      <Alert tone="success" onDismiss={() => setStage("idle")} className="animate-panel-in">
        <span className="flex items-center gap-2">
          <MailCheck className="size-4" /> {E.done}
        </span>
      </Alert>
    );
  }

  if (stage === "code") {
    return (
      <div className="space-y-3 rounded-2xl bg-card/30 px-4 py-4 ring-1 ring-inset ring-border/70">
        <CodeStep
          idPrefix="collective-email-change"
          sentText={{ first: E.sent, again: E.resent }}
          autoSubmit={false}
          submitLabel={E.save}
          submitIcon={<AtSign />}
          onSend={() => api.collectiveEmailChangeStart()}
          ready={() => {
            if (email.trim()) return true;
            document.getElementById("collective-new-email")?.focus();
            return false;
          }}
          onCancel={() => setStage("idle")}
          onVerify={async (code) => {
            await api.collectiveEmailChange(code, email.trim());
            setEmail("");
            setStage("done");
          }}
        >
          <div className="space-y-1.5">
            <FieldLabel htmlFor="collective-new-email">{E.newEmail}</FieldLabel>
            <Input id="collective-new-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t.collective.key.emailPlaceholder} autoComplete="email" />
          </div>
        </CodeStep>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Button variant="outline" onClick={() => void send()} disabled={action.busy}>
        {action.busy ? <Loader2 className="animate-spin" /> : <Mail />} {E.send}
      </Button>
      <InlineError message={action.error} />
    </div>
  );
}
