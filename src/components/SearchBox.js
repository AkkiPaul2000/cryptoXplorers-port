import React, { useEffect, useRef } from "react";
import { Autocomplete, Box, InputAdornment, TextField } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";

// The header's search on both halves of the site: "/" jumps to the field, and picking an option clears it and calls
// `onPick`. The options, how they are drawn and anything else go straight to the Autocomplete.
function SearchBox({ placeholder, label, query, setQuery, onPick, ...rest }) {
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (event) => {
      const typing = /input|textarea|select/i.test(event.target.tagName) || event.target.isContentEditable;
      if (event.key === "/" && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Autocomplete
      value={null}
      inputValue={query}
      onInputChange={(_, next, reason) => setQuery(reason === "reset" ? "" : next)}
      onChange={(_, option) => {
        if (!option) return;
        setQuery("");
        inputRef.current?.blur();
        onPick(option);
      }}
      autoHighlight // so that Enter opens the first match
      blurOnSelect
      clearOnBlur
      handleHomeEndKeys
      popupIcon={null}
      sx={{ flex: 1, maxWidth: 380, "&& .MuiOutlinedInput-root": { pr: 1.25 } }} // no room kept for a clear button: there is none
      renderInput={(params) => (
        <TextField
          {...params}
          inputRef={inputRef}
          size="small"
          placeholder={placeholder}
          inputProps={{ ...params.inputProps, "aria-label": label }}
          InputProps={{
            ...params.InputProps,
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" sx={{ color: "text.secondary" }} />
              </InputAdornment>
            ),
            endAdornment: (
              <Box component="kbd" sx={{ display: { xs: "none", md: "inline" }, mr: 0.5 }}>
                /
              </Box>
            ),
          }}
        />
      )}
      {...rest}
    />
  );
}

export default SearchBox;
