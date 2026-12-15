# Imágenes del visor fotorrealista

Si en esta carpeta están `fachada-dia.jpg` y `manifest.json`, la portada usa fotos en vez del edificio 3D.
Lo que falte se omite: sin `-noche`, la noche se simula oscureciendo la foto de día. Sin corte de un piso, ese espacio queda en la fachada.
Para ver el 3D a pesar de todo: `?modo=3d`.

## Cómo generarlas (gratis)
1. Abre https://gemini.google.com, pide imágenes en formato 16:9 y copia cada prompt de abajo.
2. Genera primero `fachada-dia.jpg`. Para las siguientes, **adjunta esa imagen como referencia** y escribe "mismo edificio, mismo estilo", así salen coherentes.
3. Guárdalas en JPG de unos 1920 px de ancho, con estos nombres exactos, en `public/renders/`.

## Ubicar los puntos
Abre el sitio con `?editar=1` y haz clic sobre la imagen. La posición `{ "x": .., "y": .. }` se copia al portapapeles. Pégala en `manifest.json`: en `hotspots` van los puntos de la fachada y en `cuts.<espacio>.rooms` los puntos de cada corte.

## Estilo común (agrégalo al final de cada prompt)
photorealistic architectural visualization, luxury real estate render, cinematic lighting, high detail, 16:9

## Prompts
- **fachada-dia.jpg**: A slender 14-storey luxury residential tower on the beachfront of Avenida del Mar, La Serena, Chile, Pacific Ocean and wide sandy beach behind, floor-to-ceiling glass with thin vertical bronze fins and white horizontal slab edges, glass balconies, rooftop terrace with wooden pergola, ground-floor glass lobby, swimming pool with sun loungers and palm trees in front, 3/4 view from a low drone, late afternoon golden hour.
- **fachada-noche.jpg**: Same building, same camera angle, blue hour at night, warm interior lights glowing in many apartments, rooftop string lights, illuminated pool, deep blue sky, calm ocean.
- **corte-piso9.jpg**: Top-down 3/4 cutaway of a single floor of that tower with the floors above removed, showing a luxury shared "demo kitchen": white marble kitchen island, long wooden dining table for 20 with pendant lights, glass perimeter walls, ocean visible beyond, warm interior lighting.
- **corte-piso10.jpg**: Same cutaway style, the "Bar Lounge" floor: walnut bar with wine wall, curved cream sofas around a round coffee table, rug, pendant lamps, cozy evening lighting.
- **corte-piso13.jpg**: Same cutaway style, floor 13 split in two: left half "quinchos" with two charcoal barbecue grills and long wooden tables, right half a bar with backlit onyx counter, stools and high tables, divided by a wooden partition.
- **corte-terraza.jpg**: Same cutaway style from above, the rooftop terrace: wooden pergola with string lights over a long table, outdoor lounge, planters, glass railing, ocean view, sunset.
- **corte-piscina.jpg**: Aerial 3/4 view of the ground-floor pool deck of the tower: rectangular turquoise pool, teak sun loungers, palm trees, beach and ocean in the background.
- **amb-kitchen.jpg**, **amb-lounge.jpg**, **amb-quinchos.jpg**, **amb-bar.jpg**, **amb-terraza.jpg**, **amb-piscina.jpg**: Eye-level interior photo of each space described above, wide lens, warm light, ocean view through the windows.
- Opcionales: `corte-piso9-noche.jpg`, `corte-piso10-noche.jpg`, `corte-piso13-noche.jpg`, `corte-terraza-noche.jpg` y `corte-piscina-noche.jpg`. Se generan con el mismo prompt del corte y "at night, warm lights on".
