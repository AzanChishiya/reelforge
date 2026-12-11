import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AppProvider } from './contexts/AppContext'
import { ExtensionsProvider } from './contexts/ExtensionsContext'
import { registerServiceWorker } from './lib/pwa'
import './styles/index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Root element is missing')

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <BrowserRouter>
      <AppProvider>
        <ExtensionsProvider>
          <App />
        </ExtensionsProvider>
      </AppProvider>
    </BrowserRouter>
  </React.StrictMode>,
)

registerServiceWorker()
