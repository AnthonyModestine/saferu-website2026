/**
 * Emit one or more JSON-LD graph objects as application/ld+json script tags.
 */
export function SeoJsonLd({ data }: { data: object | object[] }) {
  const items = Array.isArray(data) ? data : [data]
  return (
    <>
      {items.map((item, i) => (
        <script
          // Stable per-position key; content is deterministic JSON-LD
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
        />
      ))}
    </>
  )
}
