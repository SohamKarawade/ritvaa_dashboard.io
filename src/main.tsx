import './api/clock';
import './api/api';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ProductPage } from './pages/ProductPage';
import './index.css';

const product = new URLSearchParams(window.location.search).get('product');

createRoot(document.getElementById('root')!).render(
  <StrictMode>{product ? <ProductPage sku={product} /> : <App />}</StrictMode>
);
