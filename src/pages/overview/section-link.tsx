import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export function SectionLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} className="text-muted-foreground hover:text-foreground">
      {label} <ArrowRight />
    </Button>
  );
}

export function EmptyLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2">
      {icon}
      <Text variant="small">{children}</Text>
    </div>
  );
}
