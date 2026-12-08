# ProtoFlota — Control de Flota, Vencimientos & Altas (Argentina)

Aplicación web **Mobile-First (PWA)** conectada a **Supabase (San Pablo, `sa-east-1`)** para gestionar flota de carga express (tractores, semirremolques, chasis de distribución local), habilitación SENASA carga seca, choferes propios (F.931) y terceros/monotributistas (Seguro de Accidentes Personales + verificación obligatoria de Cláusula de no repetición a favor de Interprovincial), con envío de faltantes por **WhatsApp en 1 clic** y preparación para **Megatrans + GlobalGPS**.

## Cómo probarlo ahora en tu PC o celular (mismo Wi-Fi)

```bash
npm run dev
```

Abrí `http://localhost:5173` en tu PC (o la dirección `Network: http://192.168.x.x:5173` desde el navegador de tu celular).

1. Ingresá con un usuario autorizado (los nuevos administradores se invitan desde Supabase Authentication y se habilitan en `public.profiles` con `role = 'admin'` y `is_active = true`).
2. Los choferes **no tienen usuario**: solo reciben indicaciones por WhatsApp.

## Cómo publicarlo gratis para acceder desde cualquier celular (4G/5G)

1. Subí esta carpeta a un repositorio privado de GitHub (o arrastrá la carpeta `dist/` tras correr `npm run build` en Netlify Drop).
2. En **Vercel** o **Netlify**, configurá estas 2 variables de entorno (ya están en tu `.env.local`):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. Una vez publicado con HTTPS, abrilo desde Chrome (Android) o Safari (iPhone) y tocá **"Agregar a pantalla de inicio"** para usarlo como una app instalada.
