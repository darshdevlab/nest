import Image from "next/image";
import { cn } from "cn";

type WordmarkProps = {
  height: number;
  /** on-dark paints the mark white so it stays readable on the navy lockup. */
  tone?: "auto" | "on-dark";
};

/**
 * Official CloudEagle wordmark, fetched from cloudeagle.ai.
 * Source: https://cdn.prod.website-files.com/6328b08024588b7562330103/660957e9b0969e1098e75aea_updated-logo-blue.svg
 */
export function CloudEagleWordmark({ height, tone = "auto" }: WordmarkProps) {
  const width = Math.round((174 / 32) * height);
  return (
    <Image
      src="/cloudeagle-wordmark.svg"
      alt="cloudeagle.ai"
      width={width}
      height={height}
      unoptimized
      className={cn(
        "block h-auto w-auto",
        tone === "on-dark" ? "brightness-0 invert" : "dark:brightness-0 dark:invert",
      )}
      style={{ height, width }}
    />
  );
}
