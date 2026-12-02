import Image from "next/image";

type NestMarkProps = {
  size: 32 | 48;
};

export function NestMark({ size }: NestMarkProps) {
  const radius = size === 48 ? 12 : 8;
  return (
    <Image
      src="/nest-app-icon.jpg"
      alt=""
      width={size}
      height={size}
      priority={size === 48}
      className="block shrink-0 object-cover"
      style={{ width: size, height: size, borderRadius: radius }}
    />
  );
}
