import { ShardMark } from "@/components/icons";
import { cn } from "@/lib/utils";

export function BrandLoader({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-5 motion-safe:animate-[bs-rise_0.5s_cubic-bezier(0.2,0.8,0.2,1)_both]", className)}>
      <span aria-hidden="true" className="relative grid size-16 place-items-center">
        <span className="absolute -inset-5 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--brand-violet)_50%,transparent),transparent)] blur-lg motion-safe:animate-[bs-halo_2.6s_ease-in-out_infinite]" />
        <span className="absolute inset-0 overflow-hidden rounded-[22px]">
          <span className="absolute -inset-[60%] bg-[conic-gradient(from_0deg,transparent_0deg,var(--brand-violet)_90deg,var(--brand-cyan)_180deg,var(--brand-pink)_250deg,transparent_330deg)] motion-safe:animate-[spin_1.6s_linear_infinite]" />
        </span>
        <span className="relative grid size-[60px] place-items-center rounded-[20px] bg-[linear-gradient(150deg,#1d1745,#0b0e1f_60%,#1f0f29)] ring-1 ring-inset ring-white/10">
          <ShardMark className="h-8 w-auto" />
        </span>
      </span>
      {label && <p className="text-[13px] text-muted-foreground">{label}</p>}
    </div>
  );
}
