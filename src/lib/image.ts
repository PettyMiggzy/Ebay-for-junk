/** Shrink a picked photo to at most 900px and a small JPEG data URL before it is uploaded or shown. */
export function shrink(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onerror = () => rej(new Error('That photo could not be read. Try another.'))
    r.onload = () => {
      const img = new Image()
      img.onerror = () => rej(new Error('That file is not a photo we can use. Pick a JPG, PNG or WebP picture.'))
      img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.round(img.width * k)
        c.height = Math.round(img.height * k)
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
        res(c.toDataURL('image/jpeg', 0.72))
      }
      img.src = String(r.result)
    }
    r.readAsDataURL(file)
  })
}
