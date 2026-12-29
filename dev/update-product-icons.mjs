import fs from "node:fs";
import { SVGIcons2SVGFontStream } from "svgicons2svgfont";
import svg2ttf from "svg2ttf";

const stream = new SVGIcons2SVGFontStream({ fontName: "product-icons", fontHeight: 1000 });

let svg = "";
stream.on("data", chunk => (svg += chunk));
stream.on("error", err => console.error(err));
stream.on("finish", () =>
  fs.writeFileSync("icons/product-icons.ttf", Buffer.from(svg2ttf(svg).buffer))
);

const icon = fs.createReadStream("icons/activity-bar.svg");
icon.metadata = { name: "activity-bar", unicode: ["\uE001"] };
stream.write(icon);
stream.end();
