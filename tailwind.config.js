"use strict";

// npm run build:css writes public/tailwind.css with only the classes the pages use.
// Run it after adding a class. The tests fail if it was forgotten.
module.exports = {
  content: ["./public/*.html", "./public/*.js"],
  // Admins type these for a company, so they are not in the files
  safelist: [
    { pattern: /^bg-(slate|gray|red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)-(50|100)$/ },
    { pattern: /^text-(slate|gray|red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)-(500|600|700)$/ },
  ],
};
