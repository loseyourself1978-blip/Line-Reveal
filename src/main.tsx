import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initMonetization } from './monetization'

void initMonetization()

createRoot(document.getElementById('root')!).render(
  <App />
)
