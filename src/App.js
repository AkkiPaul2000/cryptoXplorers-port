import "./App.css";
import React, { Suspense, lazy } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { Box, Button, Container, ThemeProvider, Typography } from "@mui/material";
import CssBaseline from "@mui/material/CssBaseline";

import theme from "./theme/theme";
import Header from "./components/Header";
import TickerTape from "./components/TickerTape";
import Footer from "./components/Footer";
import Homepage from "./pages/Homepage";
import CoinPage from "./pages/CoinPage";
import NewsPage from "./pages/NewsPage";
import BrandLoader from "./components/BrandLoader";
import PageFade from "./components/PageFade";

// The Indian-stocks desk, reached from the swap button in the header. Its code loads only on its own
// routes, so visitors who stay on the crypto side never download it. Anyone can open it, which is why the
// portfolio itself lives only in each visitor's own browser storage.
const StocksDesk = lazy(() => import("./pages/StocksDesk"));
const StockPage = lazy(() => import("./pages/StockPage"));

function NotFound() {
  return (
    <Container maxWidth="sm" sx={{ py: 14, textAlign: "center" }}>
      <Typography variant="h1" className="gradient-text" sx={{ fontSize: { xs: "5rem", md: "7rem" } }}>
        404
      </Typography>
      <Typography variant="h5" sx={{ mb: 1 }}>
        This page drifted off-chain
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 4 }}>
        The address doesn't match any page or coin.
      </Typography>
      <Button component={Link} to="/" variant="contained" size="large">
        Back to markets
      </Button>
    </Container>
  );
}

function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter basename={process.env.PUBLIC_URL}>
        <div className="aurora" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <Box sx={{ position: "relative", zIndex: 1, minHeight: "100vh", display: "flex", flexDirection: "column" }}>
          <BrandLoader />
          <Header />
          <TickerTape />
          <Box component="main" sx={{ flex: 1 }}>
            <PageFade>
              <Suspense fallback={null}>
                <Routes>
                  <Route path="/" element={<Homepage />} />
                  <Route path="/coins/:id" element={<CoinPage />} />
                  <Route path="/news" element={<NewsPage />} />
                  <Route path="/money" element={<StocksDesk />} />
                  <Route path="/money/:symbol" element={<StockPage />} />
                  {/* The desk's address before it became MoneyXplorers, so old bookmarks still open it. */}
                  <Route path="/dalal/*" element={<Navigate to="/money" replace />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </PageFade>
          </Box>
          <Footer />
        </Box>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
