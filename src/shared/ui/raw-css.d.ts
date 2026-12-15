declare module '*.css?raw' {
  const css: string
  export default css
}

declare module '*.html?raw' {
  const html: string
  export default html
}

declare module '*.js?raw' {
  const script: string
  export default script
}

declare module '*.jpg?url' {
  const image: string
  export default image
}

declare module '*.webp?url' {
  const image: string
  export default image
}
