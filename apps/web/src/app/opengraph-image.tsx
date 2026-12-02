import { ImageResponse } from "next/og";

export const alt = "Nest by cloudeagle.ai";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: "#0b1b4a",
          color: "#f4f7ff",
          padding: "80px",
        }}
      >
        <div style={{ display: "flex", fontSize: 88, fontWeight: 700, letterSpacing: -1 }}>Nest</div>
        <div style={{ display: "flex", marginTop: 18, fontSize: 40, color: "#f4f7ff" }}>by cloudeagle.ai</div>
      </div>
    ),
    { ...size },
  );
}
