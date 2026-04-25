import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Generic proxy route for bypass CORS on any URL (Firebase Storage, etc.)
  app.get("/api/proxy", async (req, res) => {
    const targetUrl = req.query.url as string;
    if (!targetUrl) return res.status(400).send("Missing url parameter");
    
    try {
      // Clean target URL and ensure it's valid
      const sanitizedUrl = targetUrl.trim();
      
      let urlObj: URL;
      try {
        urlObj = new URL(sanitizedUrl);
      } catch (e) {
        return res.status(400).send(`Invalid URL provided: ${sanitizedUrl}`);
      }

      console.log(`Proxying request to: ${sanitizedUrl}`);
      const response = await fetch(sanitizedUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
          'Referer': urlObj.origin,
          'Accept': '*/*'
        }
      });
      
      if (!response.ok) {
        console.error(`Fetch failed with status: ${response.status} ${response.statusText}`);
        return res.status(response.status).send(`Failed to fetch from target: ${response.statusText}`);
      }
      
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      
      const contentType = response.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
        // Force attachment for common types based on URL path or type
        const urlWithoutParams = targetUrl.split('?')[0];
        if (urlWithoutParams.toLowerCase().endsWith('.md') || 
            urlWithoutParams.toLowerCase().endsWith('.txt') ||
            contentType.includes('markdown') ||
            contentType.includes('text/plain')) {
           res.setHeader('Content-Disposition', 'attachment');
        }
      }
      
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Content-Length, Content-Disposition');
      res.send(buffer);
    } catch (error: any) {
      console.error("Proxy error:", error);
      res.status(500).send(`Proxy internal error: ${error.message}`);
    }
  });

  // Keep proxy-image for backward compatibility - ensure we re-encode the URL to avoid truncation
  app.get("/api/proxy-image", (req, res) => {
    const targetUrl = req.query.url as string;
    if (!targetUrl) return res.status(400).send("Missing url parameter");
    res.redirect(`/api/proxy?url=${encodeURIComponent(targetUrl)}`);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
