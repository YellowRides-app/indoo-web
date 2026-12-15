import type { CSSProperties } from "react";
import { Courier_Prime, Oswald, Pacifico, Playfair_Display } from "next/font/google";

/* Same fonts as the phone's status_fonts.dart (Google Fonts). */
const playfair = Playfair_Display({ subsets: ["latin"], weight: ["600"], display: "swap" });
const pacifico = Pacifico({ subsets: ["latin"], weight: ["400"], display: "swap" });
const courier = Courier_Prime({ subsets: ["latin"], weight: ["700"], display: "swap" });
const oswald = Oswald({ subsets: ["latin"], weight: ["700"], display: "swap" });

/** Cycle order of the "Tt" button; the id is what the server stores. */
export const STATUS_FONT_STYLES = ["DEFAULT", "SERIF", "SCRIPT", "MONO", "BOLD"] as const;

/** Text-status backgrounds in the phone's order (text_status_screen.dart). */
export const TEXT_STATUS_COLORS = [
  "#673AB7", // Colors.deepPurple
  "#448AFF", // Colors.blueAccent
  "#009688", // Colors.teal
  "#000000", // Colors.black87 (stored as #000000)
  "#FF4081", // Colors.pinkAccent
  "#FF6E40", // Colors.deepOrangeAccent
  "#3F51B5", // Colors.indigo
];

export function statusFontStyle(id: string | null | undefined, fontSize: number): CSSProperties {
  const base: CSSProperties = { fontSize, lineHeight: 1.25, color: "#fff" };
  switch (id) {
    case "SERIF":
      return { ...base, fontFamily: playfair.style.fontFamily, fontWeight: 600 };
    case "SCRIPT":
      return { ...base, fontFamily: pacifico.style.fontFamily };
    case "MONO":
      return { ...base, fontFamily: courier.style.fontFamily, fontWeight: 700 };
    case "BOLD":
      return { ...base, fontFamily: oswald.style.fontFamily, fontWeight: 700 };
    default:
      return { ...base, fontWeight: 700 };
  }
}
