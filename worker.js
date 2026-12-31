const API_ORIGIN = "https://stelanes-emporio.onrender.com";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Keep all API traffic on the same public origin so admin cookies remain
    // same-origin. The existing Render service continues to own the API/DB.
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const upstream = new URL(url.pathname + url.search, API_ORIGIN);
      const headers = new Headers(request.headers);
      headers.delete("host");
      const init = {
        method: request.method,
        headers,
        redirect: "manual"
      };
      if (request.method !== "GET" && request.method !== "HEAD") {
        init.body = request.body;
      }
      return fetch(new Request(upstream, init));
    }

    return env.ASSETS.fetch(request);
  }
};

// Trigger isolated Cloudflare preview build.
