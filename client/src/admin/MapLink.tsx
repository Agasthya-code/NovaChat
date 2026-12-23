/** Opens the area on OpenStreetMap. The link holds only the rounded place, never who it belongs to. */
export function MapLink({ latitude, longitude }: { latitude: number; longitude: number }) {
  return <a className="map-link" href={`https://www.openstreetmap.org/#map=9/${latitude}/${longitude}`} target="_blank" rel="noreferrer">Near {latitude.toFixed(1)}, {longitude.toFixed(1)}</a>
}
