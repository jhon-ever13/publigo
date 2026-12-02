# Fase 1: Planificación y Análisis — AnunciaEdge

**Proyecto:** AnunciaEdge — Plataforma de Publicidad Bidireccional e Inteligente  
**Curso:** Arquitectura de Software — Universidad Nacional de San Cristóbal de Huamanga (UNSCH)  
**Stack:** 100% [Cloudflare Developer Platform](https://www.cloudflare.com/es-la/developer-platform/products/)  
**Ámbito geográfico:** Ayacucho, Perú (Huamanga, San Juan Bautista, Carmen Alto, Jesús Nazareno y Andrés Avelino Cáceres)

---

## 1. Contexto y Problemática Local (Ayacucho)

La economía de Ayacucho se sostiene en microempresas y trabajadores independientes: el Ministerio de la Producción registra **31,327 MYPE** en el departamento, de las cuales el **87%** opera en **comercio y servicios** ([PRODUCE, 2024](https://www.producempresarial.pe/wp-content/uploads/2024/02/Ficha_Diagnastico_Ayacucho-2023_22.02.2024.pdf)), con una tasa de informalidad MYPE del **96.1%**, muy por encima del promedio nacional de 84.8% ([PRODUCE / INEI-ENAHO, 2023](https://www.producempresarial.pe/wp-content/uploads/2024/02/Ficha-Informalidad-MYPE_20.12.2023-_rev-1.pdf)).

Pese a que el acceso a internet en hogares peruanos llegó al **92.6%** en 2024 —con el **smartphone en el 94.8% de hogares** ([OSIPTEL Erestel 2024](https://www.osiptel.gob.pe/portal-del-usuario/noticias/erestel-el-92-6-de-hogares-peruanos-tiene-acceso-a-internet-fijo-y-movil/))— y subió al **96%** en 2025 ([OSIPTEL Erestel 2025](https://www.osiptel.gob.pe/portal-del-usuario/noticias/erestel-2025-aumenta-a-96-los-hogares-peruanos-que-tienen-acceso-a-internet-fijo-o-movil)), la publicidad local sufre cuatro brechas críticas:

- **Dispersión de avisos:** Las ofertas se pierden en grupos informales de redes sociales, estados de mensajería y volantes físicos sin clasificación.
- **Demanda sin canal estructurado:** Quien necesita un producto o servicio urgente carece de un espacio ordenado donde publicar su solicitud ("Necesito...") y recibir ofertas directas de proveedores cercanos.
- **Costos prohibitivos:** Las plataformas publicitarias tradicionales no están adaptadas al presupuesto de microemprendedores locales.
- **Ceguera de métricas:** Los negocios desconocen cuántas impresiones, clics o contactos reales genera cada publicación.

## 2. Objetivos y Alcance del Proyecto

- **Objetivo general:** Diseñar y construir una PWA de publicidad bidireccional (Oferta + Demanda Activa) con emparejamiento semántico por IA, chat privado en tiempo real y analítica hiperlocal ejecutada íntegramente sobre Cloudflare.
- **Dentro del alcance (MVP):** Registro seguro con Turnstile, publicación de ofertas y solicitudes, carga de fotos en R2, moderación y búsqueda semántica con Workers AI + Vectorize, chat por anuncio con Durable Objects, campañas destacadas con Workflows y panel de métricas con Analytics Engine.
- **Fuera del alcance inicial:** Logística de reparto propio, facturación electrónica SUNAT integrada y aplicaciones nativas separadas (iOS/Android), ya que se cubre mediante PWA móvil-first.

## 3. Actores y Partes Interesadas

| Actor | Perfil en Ayacucho | Necesidad principal |
| :--- | :--- | :--- |
| **Anunciante / MYPE** | Tiendas, técnicos, restaurantes, arrendadores | Publicar rápido desde el celular, llegar a clientes cercanos y medir resultados reales. |
| **Cliente / Buscador** | Estudiantes (UNSCH), familias, profesionales | Encontrar opciones confiables o publicar una necesidad urgente sin buscar en decenas de grupos. |
| **Moderador / Admin** | Equipo gestor de la plataforma | Revisar casos escalados por la IA, prevenir fraude y supervisar la salud del sistema. |

## 4. Análisis de Viabilidad y Riesgos

| Riesgo identificado | Impacto | Mitigación en el Stack Cloudflare |
| :--- | :---: | :--- |
| Abuso de inferencia IA o spam masivo de avisos | Alto | Protección con Turnstile + Rate Limiting antes de invocar [Workers AI](https://developers.cloudflare.com/workers-ai/). |
| Facturación inesperada en conexiones WebSocket ociosas | Medio | Habilitar WebSocket Hibernation en [Durable Objects](https://developers.cloudflare.com/durable-objects/). |
| Conexiones móviles 4G inestables en zonas de Ayacucho | Alto | Frontend PWA ligero en Pages, caché en KV y entrega de imágenes desde [R2](https://www.cloudflare.com/products/r2/) sin *egress*. |
| Fallos de red al procesar moderación o vencimientos | Medio | Desacoplar tareas mediante Queues y [Workflows](https://www.cloudflare.com/solutions/workflows/) con reintentos automáticos. |

## 5. Cronograma de Ejecución por Fases (12 Semanas)

| Fase SDLC | Semanas | Entregable clave |
| :--- | :---: | :--- |
| 1. Planificación y Análisis | S1 – S2 | Diagnóstico local, alcance y matriz de riesgos. |
| 2. Especificación de Requisitos | S3 – S4 | Catálogo de RF, RNF, historias de usuario y criterios de aceptación. |
| 3. Diseño y Arquitectura (C4) | S5 – S6 | Diagramas C4, esquema SQL en D1 y registros ADR. |
| 4. Implementación en Cloudflare | S7 – S9 | PWA en Pages, API en Workers, Durable Objects, IA y Workflows. |
| 5. Pruebas y Calidad (QA) | S10 – S11 | Pruebas unitarias/integración con Wrangler, carga y seguridad. |
| 6. Despliegue y Mantenimiento | S12 | Pipeline CI/CD, observabilidad y plan de operación continua. |
