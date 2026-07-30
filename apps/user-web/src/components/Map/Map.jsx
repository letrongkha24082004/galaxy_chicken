import { useState, useEffect, useRef } from 'react'
import { X, Search, Navigation, MapPin, Loader } from 'lucide-react'
import { API_CONFIG } from '../../config/api'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './Map.css'

function MapModal({ onClose }) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [currentLocation, setCurrentLocation] = useState(null)
  const [searchResults, setSearchResults] = useState([])
  const [selectedPlace, setSelectedPlace] = useState(null)
  
  const mapRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const markerRef = useRef(null)
  const searchBoxRef = useRef(null)

  useEffect(() => {
    loadGoogleMaps()
    return () => {
      // Cleanup
      if (markerRef.current) {
        markerRef.current.setMap(null)
      }
    }
  }, [])

  const loadGoogleMaps = () => {
    if (window.google && window.google.maps) {
      initMap()
      return
    }

    if (!API_CONFIG.googleMaps.apiKey) {
      setLoading(false)
      alert('Tính năng bản đồ chưa được cấu hình Google Maps API key.')
      return
    }

    const script = document.createElement('script')
    script.src = `https://maps.googleapis.com/maps/api/js?key=${API_CONFIG.googleMaps.apiKey}&libraries=places`
    script.async = true
    script.defer = true
    script.onload = initMap
    script.onerror = () => {
      setLoading(false)
      alert('Không thể tải Google Maps')
    }
    document.head.appendChild(script)
  }

  const initMap = () => {
    // Default location (Ho Chi Minh City)
    const defaultLocation = { lat: 10.8231, lng: 106.6297 }

    const map = new window.google.maps.Map(mapRef.current, {
      center: defaultLocation,
      zoom: 13,
      styles: darkMapStyle,
      disableDefaultUI: false,
      zoomControl: true,
      mapTypeControl: false,
      streetViewControl: true,
      fullscreenControl: true
    })

    mapInstanceRef.current = map

    // Try to get user's current location with high accuracy
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const userLocation = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          }
          console.log('Vị trí hiện tại:', userLocation)
          setCurrentLocation(userLocation)
          map.setCenter(userLocation)
          map.setZoom(15)
          
          // Add marker for current location
          new window.google.maps.Marker({
            position: userLocation,
            map: map,
            icon: {
              path: window.google.maps.SymbolPath.CIRCLE,
              scale: 12,
              fillColor: '#ff69b4',
              fillOpacity: 1,
              strokeColor: '#fff',
              strokeWeight: 3
            },
            title: 'Vị trí của bạn'
          })
        },
        (error) => {
          console.log('Lỗi lấy vị trí:', error.message)
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0
        }
      )
    }

    // Initialize Places Autocomplete
    const input = document.getElementById('map-search-input')
    const autocomplete = new window.google.maps.places.Autocomplete(input, {
      fields: ['place_id', 'geometry', 'name', 'formatted_address', 'photos', 'rating', 'types']
    })

    autocomplete.bindTo('bounds', map)

    autocomplete.addListener('place_changed', () => {
      const place = autocomplete.getPlace()
      if (!place.geometry || !place.geometry.location) {
        return
      }

      // Move map to selected place
      if (place.geometry.viewport) {
        map.fitBounds(place.geometry.viewport)
      } else {
        map.setCenter(place.geometry.location)
        map.setZoom(17)
      }

      // Remove old marker
      if (markerRef.current) {
        markerRef.current.setMap(null)
      }

      // Add new marker
      markerRef.current = new window.google.maps.Marker({
        position: place.geometry.location,
        map: map,
        animation: window.google.maps.Animation.DROP,
        title: place.name
      })

      setSelectedPlace({
        name: place.name,
        address: place.formatted_address,
        rating: place.rating,
        types: place.types,
        photo: place.photos?.[0]?.getUrl({ maxWidth: 400 })
      })
    })

    setLoading(false)
  }

  const goToCurrentLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const userLocation = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          }
          console.log('Cập nhật vị trí:', userLocation)
          setCurrentLocation(userLocation)
          
          if (mapInstanceRef.current) {
            mapInstanceRef.current.setCenter(userLocation)
            mapInstanceRef.current.setZoom(16)
            
            // Add/update marker
            if (markerRef.current) {
              markerRef.current.setMap(null)
            }
            markerRef.current = new window.google.maps.Marker({
              position: userLocation,
              map: mapInstanceRef.current,
              icon: {
                path: window.google.maps.SymbolPath.CIRCLE,
                scale: 12,
                fillColor: '#ff69b4',
                fillOpacity: 1,
                strokeColor: '#fff',
                strokeWeight: 3
              },
              title: 'Vị trí của bạn'
            })
          }
        },
        (error) => {
          alert('Không thể lấy vị trí: ' + error.message)
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0
        }
      )
    } else {
      alert('Trình duyệt không hỗ trợ định vị')
    }
  }

  const getPlaceTypeLabel = (types) => {
    if (!types || types.length === 0) return ''
    const typeMap = {
      restaurant: '🍽️ Nhà hàng',
      cafe: '☕ Quán cà phê',
      store: '🏪 Cửa hàng',
      hospital: '🏥 Bệnh viện',
      school: '🏫 Trường học',
      park: '🌳 Công viên',
      hotel: '🏨 Khách sạn',
      bank: '🏦 Ngân hàng',
      gas_station: '⛽ Trạm xăng',
      pharmacy: '💊 Nhà thuốc'
    }
    for (const type of types) {
      if (typeMap[type]) return typeMap[type]
    }
    return '📍 Địa điểm'
  }

  return (
    <div className="map-overlay" onClick={onClose}>
      <div ref={dialogRef} className="map-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Bản đồ" tabIndex={-1}>
        <button className="close-btn" onClick={onClose} aria-label="Đóng bản đồ">
          <X size={22} aria-hidden="true" />
        </button>

        <div className="map-header">
          <h2>🗺️ Bản đồ</h2>
          <div className="map-search">
            <Search size={18} />
            <input
              id="map-search-input"
              type="text"
              placeholder="Tìm kiếm địa điểm..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="map-container">
          {loading && (
            <div className="map-loading">
              <Loader className="spinner" size={40} />
              <p>Đang tải bản đồ...</p>
            </div>
          )}
          <div ref={mapRef} className="google-map"></div>

          <button className="location-btn" onClick={goToCurrentLocation} title="Vị trí của tôi" aria-label="Đi đến vị trí của tôi">
            <Navigation size={20} aria-hidden="true" />
          </button>

          {selectedPlace && (
            <div className="place-info">
              {selectedPlace.photo && (
                <img src={selectedPlace.photo} alt={selectedPlace.name} className="place-photo" />
              )}
              <div className="place-details">
                <span className="place-type">{getPlaceTypeLabel(selectedPlace.types)}</span>
                <h3>{selectedPlace.name}</h3>
                <p className="place-address">
                  <MapPin size={14} />
                  {selectedPlace.address}
                </p>
                {selectedPlace.rating && (
                  <div className="place-rating">
                    ⭐ {selectedPlace.rating}/5
                  </div>
                )}
              </div>
              <button className="close-place" onClick={() => setSelectedPlace(null)}>
                <X size={18} />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// Dark theme for Google Maps
const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#1d1d1d' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1d1d1d' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8a8a8a' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#263c3f' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#6b9a76' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2c2c2c' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#1d1d1d' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3c3c3c' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#1d1d1d' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#2f2f2f' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#515c6d' }] }
]

export default MapModal
