import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import { webApi } from './webApi'

if (typeof window !== 'undefined' && !(window as any).api) {
  ;(window as any).api = webApi
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
