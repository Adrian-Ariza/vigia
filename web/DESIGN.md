# Interfaz de GeoAlertaBot

El rediseño conserva React, Vite, Leaflet y los contratos de la API. Los indicadores,
reportes, barrios y pronósticos siguen proviniendo de los servicios existentes.
Las imágenes facilitadas por el usuario ilustran el proceso y no son resultados del modelo.
Las 72 horas indican la duración del efecto de los reportes, no un plazo de validación.

Componentes compartidos: ThemeToggle (preferencia local, sistema y sincronización entre pestañas),
Reveal (entrada breve con Motion y soporte de movimiento reducido) y UiIcon (Lucide).
El tema se aplica antes de cargar React para evitar un destello del modo contrario.
Los controles, popups y formularios del mapa siguen el tema sin invertir las imágenes satelitales.

Referencias consultadas para patrones de composición y accesibilidad:
- Magic UI Bento Grid: https://magicui.design/docs/components/bento-grid
- Aceternity Bento Grid: https://ui.aceternity.com/components/bento-grid
- React Bits Fade Content: https://www.reactbits.dev/animations/fade-content
- shadcn Button: https://ui.shadcn.com/docs/components/button
- Motion Primitives: https://motion-primitives.com/ (no accesible durante la consulta)

Se adaptan los patrones al CSS existente; no se introduce Tailwind ni se copia una
plantilla completa. Dependencias incorporadas: lucide-react y motion.
