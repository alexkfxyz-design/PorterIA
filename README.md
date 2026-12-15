# PorterIA · Conserje virtual del Edificio Playa Serena

Agente que atiende a los residentes por WhatsApp: reserva áreas comunes, informa disponibilidad,
registra averías, agenda visitas técnicas y responde dudas de las normas del edificio.
Incluye un sitio con la torre en 3D y un panel de administración.

## Cómo está armado

| Parte | Dónde |
|---|---|
| Sitio 3D (torre, día/noche, pisos que se abren, chat de prueba) | `src/components/Experience.tsx`, `Tower3D.tsx`, `ChatPanel.tsx` |
| Panel de administración (`/admin`) | `src/components/Admin.tsx`, `src/app/api/admin/*` |
| Agente (Gemini gratis o Claude, con herramientas) | `src/lib/agent.ts` |
| Reglas del edificio (horarios, aforos, tarifas, 6 h máx.) | `src/lib/rules.ts` |
| Datos (Firestore; memoria local si no hay Firebase) | `src/lib/db.ts` |
| Webhook de WhatsApp | `src/app/api/whatsapp/route.ts` |

Las reglas duras se validan en código: el modelo no puede crear una reserva que choque, exceda
el aforo, pase de 6 horas o quede fuera del horario del día.

## Desarrollo local

```bash
npm install
cp .env.example .env.local   # completa al menos GEMINI_API_KEY (gratis) o ANTHROPIC_API_KEY
npm run dev
```

Sin `FIREBASE_SERVICE_ACCOUNT` los datos viven en memoria (se pierden al reiniciar) y el panel
no pide login.

## Puesta en marcha

1. **Firebase**: Firestore en `southamerica-west1`; Authentication con correo y contraseña.
   Crea el usuario administrador y pon su correo en `ADMIN_EMAILS`. Publica `firestore.rules`.
2. **Vercel**: importa el repositorio, carga las variables de `.env.example` y despliega.
3. **Meta / WhatsApp**: en la app de Meta for Developers → WhatsApp → Configuración,
   configura el webhook con la URL `https://TU-DOMINIO/api/whatsapp`, el mismo
   `WHATSAPP_VERIFY_TOKEN`, y suscríbete al campo `messages`.
4. Para producción, reemplaza el token temporal por uno permanente de un usuario del sistema
   (Meta Business → Configuración → Usuarios del sistema) y registra el número real.
