import Link from "next/link";
import { cn } from "@/lib/utils";

interface LogoProps {
  href?: string;
  collapsed?: boolean;
  className?: string;
  showTagline?: boolean;
}

export function Logo({
  href = "/",
  collapsed = false,
  className,
  showTagline = false,
}: LogoProps) {
  const content = (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/unlost-logo.png"
        alt="Unlost"
        className="h-8 w-8 shrink-0 rounded-md object-cover shadow-xs"
      />
      {!collapsed && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-bold tracking-tight text-[#0F172A]">
            Unlost
          </span>
          {showTagline && (
            <span className="mt-0.5 text-[11px] font-normal text-[#475569]">
              Lost doesn&apos;t mean gone.
            </span>
          )}
        </span>
      )}
    </span>
  );

  if (!href) {
    return content;
  }

  return (
    <Link href={href} className="focus:outline-none">
      {content}
    </Link>
  );
}
