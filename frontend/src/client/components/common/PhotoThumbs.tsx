export default function PhotoThumbs({ urls }: { urls?: string[] }) {
  if (!urls?.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {urls.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          <img
            src={url}
            alt={`Photo ${i + 1} of the returned item`}
            className="h-16 w-16 rounded-lg object-cover ring-1 ring-gray-200"
          />
        </a>
      ))}
    </div>
  )
}
