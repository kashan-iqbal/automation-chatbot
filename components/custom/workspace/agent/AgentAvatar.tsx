import { Bot } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "cn";

type AgentAvatarProps = {
  src: string;
  /** Tailwind size class, e.g. "size-9". */
  className?: string;
  /** Tailwind size class for the fallback icon. */
  iconClassName?: string;
};

/** Agent avatar with a consistent Bot fallback, used across AgentSpace. */
export function AgentAvatar({
  src,
  className,
  iconClassName = "size-4",
}: AgentAvatarProps) {
  return (
    <Avatar className={cn("bg-muted", className)}>
      <AvatarImage src={src} alt="" />
      <AvatarFallback>
        <Bot className={cn("text-muted-foreground", iconClassName)} />
      </AvatarFallback>
    </Avatar>
  );
}
