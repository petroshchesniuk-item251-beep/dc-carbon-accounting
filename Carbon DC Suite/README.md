# Carbon DC

A static engineering-calculator prototype for data-center electricity use, Scope 2 emissions, cooling efficiency, hardware replacement, and software carbon intensity.

## Run locally

The application loads local JSON data with `fetch()`, so open it through a local HTTP server rather than directly as a `file://` URL. From this directory, run:

```powershell
python -m http.server 8000
```

If Python is unavailable, you can use PHP instead:

```powershell
php -S localhost:8000
```

Then open `http://localhost:8000` in a browser. Tailwind CSS, Chart.js, html2pdf.js, and the optional web fonts are loaded from CDNs; those features need a network connection.

## Project layout

- `index.html` — calculator hub
- `module1.html` … `module5.html` — individual calculator screens
- `modules/module-definitions.json` — hub labels and module metadata
- `js/calculator-engine.js` — shared data loader and calculation functions
- `js/app.js` — forms, charts, results, and report export
- `data/` — grid, server, embodied-carbon, and cooling assumptions
- `css/styles.css` — shared responsive interface styles
- `tests/` — formula and validation checks

Run the built-in tests with `npm test` (Node.js required; no package installation is needed).

## Assumptions and limitations

The JSON files identify their source families and link to source repositories, but the numeric profiles are rounded illustrative planning inputs rather than direct, product-specific benchmark submissions or independently verified inventories. In particular, Ukraine reconstruction cases and market-based factors are modeled scenarios. Replace these assumptions with traceable, dated, region-specific data before using results for public disclosure or procurement.

The power model uses the requested workload equation. Module 3 applies its temperature coefficient only to the non-IT facility-load proxy. Module 4 compares one old unit with one replacement unit and uses the selected service life to evaluate carbon payback. Module 5 applies selected energy and grid-factor reductions multiplicatively and reports embodied carbon amortized monthly across the specified fleet and lifespan. These simplified boundaries should be expanded to match the relevant reporting standard and system boundary for formal assessments.
