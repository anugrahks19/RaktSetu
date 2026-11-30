
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RaktSetu", short_name: "RaktSetu", start_url: "/", display: "standalone",
    background_color: "#fffaf8", theme_color: "#851a39", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
