import { ArrowUpRight, Check, Code2, Cpu, FileText, Github, Globe, HardDrive, Info, Layers, Linkedin, Mail, Scale, ScrollText, Tag, type LucideIcon } from "lucide-react";

import { useState } from "react";

import { t } from "@/i18n";
import { deviceKind, platform } from "@/lib/platform";
import { isRemote } from "@/lib/preview-flag";
import { ShardMark } from "@/components/icons";
import { APP_VERSION } from "@/lib/version";

import { CollectiveArt } from "./gem-art";
import { BRAND_LINE, Kicker, POSITIONING, SLOGAN, OptionalBadge } from "./shared";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";
import { UpdateRow } from "@/components/update-row";
import { updatesApi } from "@/lib/api/updates";
import { errorText } from "@/lib/use-action";

const REPOSITORY = "https://github.com/egedursun/blackshard-engram";

const LOCAL_MODELS = [
  ["Whisper large-v3-turbo", "whisper"],
  ["Silero VAD", "vad"],
  ["3D-Speaker CAM++", "speaker"],
  ["multilingual-e5-small", "tagging"],
  ["VoxCPM2", "tts"],
  ["LAM", "lam"],
  ["Ditto", "ditto"],
  ["mmBERT Emotions", "emotion"],
  ["SAM 3D Body", "sam3d"],
  ["LaMa", "lama"],
  ["Beagle 5.5", "beagle"],
  ["FLARE", "flare"],
  ["PharmCAT", "pharmcat"],
  ["Haplogrep 3", "haplogrep"],
  ["Qwen3-VL 2B", "vision"],
  ["SigLIP 2", "siglip"],
  ["Z-Image-Turbo", "drawing"],
  ["ACE-Step 1.5", "music"],
  ["YoloMT", "yolomt"],
  ["MiDashengLM", "midashenglm"],
  ["CLIP · CG-DETR", "videoSearch"],
  ["CLAP · QD-DETR", "audioSearch"],
] as const;

const STACK = [
  ["Tauri", "tauri"],
  ["React", "react"],
  ["three.js", "three"],
  ["OpenSearch", "opensearch"],
  ["ONNX Runtime", "onnx"],
  ["whisper.cpp", "whisperCpp"],
  ["llama.cpp", "llamaCpp"],
] as const;

const PLATFORM_NAMES = { macos: "macOS", windows: "Windows", linux: "Linux" } as const;

function LinkRow({ icon: Icon, label, value, href }: { icon: LucideIcon; label: string; value: string; href: string }) {
  const link = useOpenLink();
  return (
    <button
      type="button"
      onClick={() => link.open(href, ["http:", "https:", "mailto:"])}
      className="group flex w-full cursor-pointer items-center gap-4 rounded-xl px-4 py-3 text-left outline-none ring-1 ring-inset ring-transparent transition-colors hover:bg-white/[0.04] hover:ring-border/70 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground ring-1 ring-inset ring-border/70 transition-colors group-hover:text-foreground">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] text-muted-foreground">{label}</span>
        <span className="block truncate text-[14px] text-foreground">{value}</span>
        <LinkFailed show={link.failed !== null} className="block" />
      </span>
      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );
}

function ExternalLink({ icon: Icon, label, href }: { icon: LucideIcon; label: string; href: string }) {
  const link = useOpenLink();
  return (
    <>
    <button
      type="button"
      onClick={() => link.open(href, ["http:", "https:", "mailto:"])}
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-foreground/[0.05] px-3 py-2 text-[12.5px] font-medium text-foreground/85 ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="size-3.5 text-brand-cyan" />
      {label}
      <ArrowUpRight className="size-3.5 text-muted-foreground" />
    </button>
    <LinkFailed show={link.failed !== null} />
    </>
  );
}

function ShowLogs({ label }: { label: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFailed(null);
          updatesApi.logsReveal().catch((e: unknown) => setFailed(errorText(e)));
        }}
        className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-foreground/[0.05] px-3 py-2 text-[12.5px] font-medium text-foreground/85 ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <FileText className="size-3.5 text-brand-cyan" />
        {label}
      </button>
      {failed && <p role="status" className="basis-full text-[12px] text-muted-foreground">{failed}</p>}
    </>
  );
}

function ReleaseAndLicense({ version }: { version: string }) {
  const r = t.about.info.release;
  const l = t.about.info.license;
  const early = version.startsWith("0.");
  return (
    <section className="overflow-hidden rounded-[22px] bg-card/50 ring-1 ring-inset ring-border/70">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <div className="relative flex min-w-0 flex-col gap-5 overflow-hidden border-b border-border/60 p-5 sm:p-6 lg:border-r lg:border-b-0">
          <span className="pointer-events-none absolute -top-20 -left-16 size-56 rounded-full bg-brand-violet/15 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-center gap-2.5">
            <Tag className="size-4 text-brand-lavender" />
            <p className="text-[12.5px] font-medium text-brand-lavender">{r.kicker}</p>
          </div>
          <div className="relative flex flex-wrap items-end gap-3">
            <p className="text-[34px] leading-none sm:text-[40px] font-semibold tracking-[-0.03em] text-foreground tabular-nums">{version}</p>
            <span className={early ? "mb-1 rounded-full bg-amber-300/12 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-200 ring-1 ring-inset ring-amber-300/30" : "mb-1 rounded-full bg-emerald-400/12 px-2.5 py-0.5 text-[11.5px] font-medium text-emerald-300 ring-1 ring-inset ring-emerald-400/30"}>
              {early ? r.early : r.stable}
            </span>
          </div>
          <p className="relative max-w-md text-[13px] leading-6 text-muted-foreground">{r.body}</p>
          <dl className="relative mt-auto grid grid-cols-3 gap-4 border-t border-border/60 pt-4">
            {[
              [r.platform, isRemote ? deviceKind() : PLATFORM_NAMES[platform]],
              [r.license, "Apache-2.0"],
              [r.price, r.free],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
                <dd data-version-fact className="mt-0.5 text-[13.5px] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
          <UpdateRow className="relative" />
          <div className="relative flex flex-wrap gap-2">
            <ExternalLink icon={ScrollText} label={r.notes} href={`${REPOSITORY}/releases`} />
            <ExternalLink icon={Code2} label={r.source} href={REPOSITORY} />
            {!isRemote && <ShowLogs label={r.logs} />}
          </div>
        </div>
        <div className="min-w-0 space-y-4 p-5 sm:p-6">
          <div className="flex items-center gap-2.5">
            <Scale className="size-4 text-brand-cyan" />
            <p className="text-[12.5px] font-medium text-brand-cyan">{l.title}</p>
          </div>
          <div>
            <p className="text-[19px] font-semibold tracking-[-0.01em] text-foreground">{l.name}</p>
            <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{l.body}</p>
          </div>
          <ul className="space-y-2">
            {l.points.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-[13px] leading-6 text-foreground/85">
                <span className="mt-1 grid size-4 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  <Check className="size-3" />
                </span>
                {point}
              </li>
            ))}
          </ul>
          <p className="text-[12.5px] leading-5 text-muted-foreground">{l.warranty}</p>
          <div className="flex items-start gap-2.5 rounded-xl bg-amber-300/[0.06] px-3.5 py-3 text-[12.5px] leading-5 text-amber-100/85 ring-1 ring-inset ring-amber-300/20">
            <Info className="mt-0.5 size-3.5 shrink-0 text-amber-300" />
            {l.lamNote}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <p className="text-[12.5px] text-foreground/70">{l.copyright}</p>
            <div className="flex flex-wrap gap-2">
              <ExternalLink icon={Scale} label={l.licenseLink} href={`${REPOSITORY}/blob/main/LICENSE`} />
              <ExternalLink icon={ScrollText} label={l.noticesLink} href={`${REPOSITORY}/blob/main/THIRD_PARTY_NOTICES.md`} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ListCard({ icon: Icon, title, body, rows }: { icon: LucideIcon; title: string; body: string; rows: [string, string][] }) {
  return (
    <section className="min-w-0 rounded-[22px] bg-card/50 p-5 ring-1 ring-inset ring-border/70 sm:p-6">
      <div className="flex items-start gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[16px] font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{body}</p>
        </div>
      </div>
      <ul className="mt-5 divide-y divide-border/60">
        {rows.map(([name, role]) => (
          <li key={name} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <span className="text-[13.5px] font-medium text-foreground">{name}</span>
            <span className="text-[12.5px] text-muted-foreground sm:text-right">{role}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AboutInfo() {
  const m = t.about.info;
  const version = APP_VERSION;

  return (
    <div className="space-y-4 pt-4 pb-10 sm:space-y-6">
      <section className="relative overflow-hidden rounded-[28px] bg-[radial-gradient(120%_120%_at_0%_0%,rgba(91,63,214,.28),rgba(5,6,13,.9)_55%)] p-5 ring-1 ring-inset ring-border/70 sm:p-8">
        <div className="flex items-center gap-4 sm:gap-6">
          <span className="glass grid size-16 shrink-0 place-items-center rounded-[20px] ring-1 ring-inset ring-white/10 sm:size-20 sm:rounded-[24px]">
            <ShardMark className="h-11 w-auto sm:h-14" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="brand-text text-[24px] leading-none font-semibold tracking-[-0.02em] sm:text-[28px]">BlackShard</p>
              <span className="rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-[12px] text-foreground/80 ring-1 ring-inset ring-border/70 tabular-nums">v{version}</span>
            </div>
            <p className="mt-2 text-[14px] leading-5 text-foreground/80">{SLOGAN}</p>
            <p className="mt-1 text-[13px] text-muted-foreground">{BRAND_LINE}</p>
          </div>
        </div>
        <p className="mt-5 max-w-3xl text-[13.5px] leading-6 text-muted-foreground sm:mt-7 sm:text-[14px] sm:leading-7">{POSITIONING}</p>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="min-w-0 rounded-[22px] bg-card/50 p-5 ring-1 ring-inset ring-border/70 sm:p-6">
          <Kicker>{m.developer}</Kicker>
          <div className="mt-3 flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary-from to-primary-to text-[20px] font-semibold text-primary-foreground shadow-[0_10px_30px_-12px_rgba(139,108,255,.9)]">ED</span>
            <div className="min-w-0">
              <p className="text-[19px] font-semibold tracking-[-0.01em] text-foreground">Ege Dogan Dursun</p>
              <p className="text-[13px] text-muted-foreground">{m.creator}</p>
            </div>
          </div>
          <div className="mt-5 -mx-1 space-y-1">
            <LinkRow icon={Linkedin} label="LinkedIn" value="/in/egedogandursun" href="https://www.linkedin.com/in/egedogandursun" />
            <LinkRow icon={Github} label="GitHub" value="github.com/egedursun" href="https://github.com/egedursun" />
            <LinkRow icon={Mail} label={m.contact} value="edogandursun@gmail.com" href="mailto:edogandursun@gmail.com" />
            <LinkRow icon={Globe} label={m.website} value="egedursun.github.io/blackshard-engram" href="https://egedursun.github.io/blackshard-engram" />
          </div>
        </section>

        <section className="relative grid min-w-0 overflow-hidden rounded-[22px] bg-[#05060d] ring-1 ring-inset ring-brand-cyan/20">
          <CollectiveArt className="absolute inset-0 size-full opacity-60" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#05060d] via-[#05060d]/70 to-transparent" />
          <div className="relative mt-auto space-y-2.5 p-5 pt-32 sm:p-6 sm:pt-40">
            <div className="flex items-center gap-2.5">
              <Kicker className="text-brand-cyan">{m.visionKicker}</Kicker>
              <OptionalBadge />
            </div>
            <p className="text-[20px] font-semibold tracking-[-0.02em] text-white">Obsidian Collective</p>
            <p className="text-[13.5px] leading-6 text-white/75">{m.visionBody}</p>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <ListCard icon={Cpu} title={m.models.title} body={m.models.body} rows={LOCAL_MODELS.map(([name, key]): [string, string] => [name, m.models.roles[key]])} />
        <ListCard icon={Layers} title={m.stack.title} body={m.stack.body} rows={STACK.map(([name, key]): [string, string] => [name, m.stack.roles[key]])} />
      </div>

      <ReleaseAndLicense version={version} />

      <section className="flex items-start gap-4 rounded-[22px] bg-card/50 p-5 ring-1 ring-inset ring-border/70 sm:p-6">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-foreground/[0.05] text-muted-foreground ring-1 ring-inset ring-border/70">
          <HardDrive className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-foreground">{m.data.title}</p>
          <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{m.data.body}</p>
        </div>
      </section>
    </div>
  );
}
