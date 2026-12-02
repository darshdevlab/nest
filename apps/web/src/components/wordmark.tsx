import Image from "next/image";

type WordmarkProps = {
  height: number;
};

/**
 * Official CloudEagle wordmark, fetched from cloudeagle.ai.
 * Source: https://cdn.prod.website-files.com/6328b08024588b7562330103/660957e9b0969e1098e75aea_updated-logo-blue.svg
 */
export function CloudEagleWordmark({ height }: WordmarkProps) {
  const width = Math.round((174 / 32) * height);
  return (
    <Image
      src="/cloudeagle-wordmark.svg"
      alt="cloudeagle.ai"
      width={width}
      height={height}
      unoptimized
      className="block h-auto w-auto"
      style={{ height, width }}
    />
  );
}
