import React from "react";
import { Box, Paper, Typography } from "@mui/material";
import ArticleIcon from "@mui/icons-material/Article";
import { tokens } from "../theme/theme";
import { reportText } from "../utils/stockReport";
import { CopyButton, TONE_COLOR } from "./StockBits";
import { CardTitle } from "./ui";

const Title = ({ children }) => (
  <Typography variant="subtitle2" component="h3" fontWeight={800} sx={{ mb: 0.75 }}>
    {children}
  </Typography>
);

// What is good for the share has a green dot and what is bad for it a red one; the words say it too.
const Lines = ({ lines }) => (
  <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 0.75 }}>
    {lines.map(({ text, tone = "neutral" }) => (
      <Box component="li" key={text} sx={{ display: "flex", gap: 1.1, alignItems: "baseline" }}>
        <Box sx={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, bgcolor: TONE_COLOR[tone], transform: "translateY(-1px)" }} />
        <Typography variant="body2" sx={{ lineHeight: 1.55, minWidth: 0, overflowWrap: "anywhere" }}>
          {text}
        </Typography>
      </Box>
    ))}
  </Box>
);

// The written report on one stock: the `sections` of stockReport(). Copied, it also has the plan (`rows`) and the forecast
// (`outlook`), which stand elsewhere on the page. `loading` is true while the news and the accounts are still on their way.
function StockReport({ stock, rows, outlook, sections, loading = false }) {
  const [short, ...rest] = sections;
  const risks = rest.find((section) => section.pairs);
  return (
    <Paper variant="glass" component="section" aria-label="The report" sx={{ p: { xs: 2, md: 3 }, mb: { xs: 4, md: 5 } }}>
      <CardTitle
        icon={<ArticleIcon />}
        color={tokens.gold}
        title={`The report on ${stock.symbol}`}
        action={
          <CopyButton text={() => reportText({ stock, rows, outlook, sections })} variant="contained">
            Copy the report
          </CopyButton>
        }
      />
      <Box sx={{ p: 2, mb: 2.5, borderRadius: "14px", borderLeft: `3px solid ${tokens.gold}`, bgcolor: "rgba(148,163,184,0.06)" }}>
        {short.lines.map(({ text }, i) => (
          <Typography key={text} variant={i ? "body2" : "h6"} component="p" sx={{ lineHeight: 1.55, ...(i ? { mt: 0.5 } : { fontSize: "1.1rem" }) }}>
            {text}
          </Typography>
        ))}
      </Box>
      {/* Two columns that fill up by themselves, whichever sections there are. */}
      <Box sx={{ columnCount: { xs: 1, md: 2 }, columnGap: 4, "& > *": { breakInside: "avoid", mb: 2.5 } }}>
        {rest
          .filter((section) => section.lines)
          .map(({ key, title, lines }) => (
            <Box key={key}>
              <Title>{title}</Title>
              <Lines lines={lines} />
            </Box>
          ))}
      </Box>
      {loading && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
          Still reading the news and the accounts…
        </Typography>
      )}
      {risks && (
        <Box sx={{ pt: 2, borderTop: `1px solid ${tokens.line}` }}>
          <Title>{risks.title}</Title>
          <Box component="dl" sx={{ m: 0, display: "grid", gap: { xs: 1.25, md: "10px 24px" }, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 2fr) minmax(0, 3fr)" }, "& dd": { m: 0, mt: { xs: -1, md: 0 } } }}>
            {risks.pairs.map(([what, then]) => (
              <React.Fragment key={what}>
                <Typography component="dt" variant="body2" fontWeight={700} sx={{ lineHeight: 1.55 }}>
                  {what}
                </Typography>
                <Typography component="dd" variant="body2" color="text.secondary" sx={{ lineHeight: 1.55 }}>
                  {then}
                </Typography>
              </React.Fragment>
            ))}
          </Box>
        </Box>
      )}
    </Paper>
  );
}

export default StockReport;
