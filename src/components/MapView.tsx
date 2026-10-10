import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Listing } from '../lib/types'

export default function MapView({ lat, lng, radiusMi, listings }: { lat: number; lng: number; radiusMi: number; listings: Listing[] }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const circle = useRef<L.Circle | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false }).setView([lat, lng], 8)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, className: 'dark-tiles', attribution: '© OpenStreetMap contributors' }).addTo(m)
    circle.current = L.circle([lat, lng], { radius: radiusMi * 1609.34, color: '#39ff14', weight: 2, fillColor: '#39ff14', fillOpacity: 0.12 }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // the page re-renders every second and passes a new array each time; redraw only when the jobs really change
  const listingKey = listings.slice(0, 40).map((l) => l.id).join()
  useEffect(() => {
    const m = map.current
    if (!m || !circle.current || !layer.current) return
    circle.current.setLatLng([lat, lng]).setRadius(radiusMi * 1609.34)
    m.fitBounds(circle.current.getBounds(), { padding: [10, 10], animate: true })
    layer.current.clearLayers()
    L.circleMarker([lat, lng], { radius: 6, color: '#fff', fillColor: '#39ff14', fillOpacity: 1, weight: 2 }).addTo(layer.current)
    listings.slice(0, 40).forEach((l) => L.circleMarker([l.lat, l.lng], { radius: 4, color: '#39ff14', weight: 1, fillColor: '#000', fillOpacity: 1 }).bindTooltip(l.title).addTo(layer.current!))
  }, [lat, lng, radiusMi, listingKey])

  return <div ref={el} className="map" role="img" aria-label="Coverage area map" />
}
