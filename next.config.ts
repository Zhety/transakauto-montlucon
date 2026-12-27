import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Permet de lancer un `next build` de vérification pendant qu'un `next dev`
   * tourne : sans dossier séparé, les deux écrasent le même `.next` et le
   * serveur de dev part en erreur 500.
   */
  distDir: process.env.NEXT_DIST_DIR ?? ".next",

  /**
   * Plaquette PDF : @react-pdf/renderer et sharp restent des modules Node
   * classiques (pas de bundling), et la fonction emporte les polices Poppins
   * et le logo qu'elle lit sur le disque.
   */
  serverExternalPackages: ["@react-pdf/renderer", "sharp"],

  /**
   * Robots servis en rendu bloquant (métadonnées non diffusées en flux) : les
   * pages du sous-domaine annonces sont dynamiques, et en flux un `notFound()`
   * ou une redirection décidés dans `generateMetadata` partent en 200 avec une
   * page « introuvable » ou un meta refresh, que Search Console classe en
   * « noindex ». Liste par défaut de Next complétée des robots Google.
   */
  htmlLimitedBots:
    /Googlebot|Google-InspectionTool|Storebot-Google|AdsBot-Google|GoogleOther|APIs-Google|Mediapartners-Google|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti/i,
  outputFileTracingIncludes: {
    "/api/board/plaquette": ["./src/assets/fonts/*.ttf", "./src/assets/plaquette/*.jpg", "./public/transakauto-logo.png"],
  },

  /** Une seule URL canonique : le www renvoie vers le domaine nu. */
  async redirects() {
    return [
      // Chemins d'affichage des annonces Google Ads : décoratifs côté Google,
      // mais autant qu'ils mènent quelque part si quelqu'un les saisit.
      // `:path+` (au moins un segment) et non `:path*`, qui capturait aussi
      // /estimation et /reprise eux-mêmes : boucle de redirection infinie.
      { source: "/estimation/:path+", destination: "/estimation", permanent: false },
      { source: "/reprise/:path+", destination: "/reprise", permanent: false },
      // Les annonces vivent sur leur sous-domaine : le même chemin sur le
      // domaine principal y renvoie (pas de contenu en double pour Google).
      {
        source: "/annonces/:path*",
        has: [{ type: "host", value: "transakautomontlucon.com" }],
        destination: "https://annonces.transakautomontlucon.com/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.transakautomontlucon.com" }],
        destination: "https://transakautomontlucon.com/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
