# Ritvaa Analytics Dashboard

A sales, stock, delivery and store dashboard for Ritvaa, a jewellery brand that sells online and in its own store. 25 pages, one design, every chart clickable.

![Overview](screenshots/overview.jpg)

## What it does

| Area | Pages |
|---|---|
| Sales | Overview (online and store), Products, Trending, Calendar, Black Friday Sale, Vendor |
| Orders | Search, Alerts for risky orders, Delivery Partners, Map of India down to PIN code |
| Marketing | Abandoned Cart, Competitor comparison, Smart Pricing |
| Stock | Stock Analysis, Restock Status, Stock Intelligence, Slow and Dead Stock, SKU Search |
| Store | Customer Feedback, End-of-day Reports, Stock Changes |
| Team | Teams, users and activity log, AI Assistant that answers questions about the data |

- Click a bar or slice to filter the whole page, double-click it to see the products behind it
- Month-end forecast of orders and revenue, tested against past months
- Order alerts from a customer's and a PIN code's earlier returns and cancellations
- Excel, PDF and ZIP reports written in the browser, without a library
- Dark and light mode, works on phones

| | |
|---|---|
| ![Products](screenshots/products.jpg) | ![Stock](screenshots/stock.jpg) |
| ![Abandoned Cart](screenshots/abandoned-cart.jpg) | ![Competitor](screenshots/competitor.jpg) |
| ![Teams](screenshots/teams.jpg) | ![Black Friday](screenshots/black-friday.jpg) |

## Built with

React, TypeScript, Vite and Tailwind CSS. The charts are hand-written SVG and the map uses MapLibre.
The dashboard was made for a FastAPI and PostgreSQL backend. Here the same API is answered in the browser (`src/api`), so it runs as a static site.

Orders, customers, vendors, competitors, prices and all figures here are generated sample data, not Ritvaa's business numbers.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the site to `docs/`, the folder GitHub Pages serves.
