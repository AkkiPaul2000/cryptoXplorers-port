const { createProxyMiddleware } = require("http-proxy-middleware");
const stockFeeds = require("./config/stockFeeds.json");

// Only the feeds need a proxy (no CORS headers); every other API is called directly.
module.exports = function setupProxy(app) {
  app.use(
    "/rss/cointelegraph",
    createProxyMiddleware({
      target: "https://cointelegraph.com",
      changeOrigin: true,
      pathRewrite: { "^/rss/cointelegraph": "/rss" },
    })
  );

  app.use(
    "/rss/coindesk",
    createProxyMiddleware({
      target: "https://www.coindesk.com",
      changeOrigin: true,
      pathRewrite: { "^/rss/coindesk": "/arc/outboundfeeds/rss" },
    })
  );

  // The Indian-stock feeds for /money: /feeds/<name> → its upstream URL.
  Object.entries(stockFeeds).forEach(([name, url]) => {
    const { origin, pathname, search } = new URL(url);
    app.use(`/feeds/${name}`, createProxyMiddleware({ target: origin, changeOrigin: true, pathRewrite: () => pathname + search }));
  });
};
