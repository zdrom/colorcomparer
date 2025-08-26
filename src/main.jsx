import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import ColorMatcher from '../accessible_beige_color_match_tool.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ColorMatcher />
  </StrictMode>,
)