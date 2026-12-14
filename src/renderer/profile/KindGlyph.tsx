import type { Kind } from './achievements'
import type { Appearance, View } from './appearance'

// The legend and record lists share the same three miniature sculptures.
export function KindGlyph({ kind }: { kind: Kind }) {
  return <svg className="art-glyph" data-kind={kind} viewBox="0 0 48 48" aria-hidden="true">
    <use href={'#art-' + kind} />
  </svg>
}

export function KindGlyphDefs({ view, colors }: { view: View | 'world'; colors: Appearance['colors'] }) {
  if (view === 'world') return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      <g id="art-小事" transform="scale(3)" shapeRendering="crispEdges">
        <path fill="#239771" d="M1 5H6V6H8V4H10V3H15V7H14V8H12V9H9V13H7V10H4V9H2V8H1Z"/>
        <path fill="#b8f470" d="M1 5H6V6H8V9H6V8H4V7H1ZM8 5H10V3H15V5H12V6H10V8H8ZM7 10H8V13H7Z"/>
        <path fill="#e19b59" d="M3 14H5V12H11V13H13V15H3Z"/>
      </g>
      <g id="art-大事" transform="scale(3)" shapeRendering="crispEdges">
        <path fill="#518acc" d="M0 14V11H2V8H4V5H6V2H9V5H10V7H13V9H14V12H16V14Z"/>
        <path fill="#8bdced" d="M1 13V11H3V8H5V5H7V9H6V11H5V13ZM10 10V8H12V10Z"/>
        <path fill="#fffcf0" d="M3 9V7H4V5H6V2H9V5H10V7H8V6H7V8H5V9ZM10 9V7H13V9Z"/>
      </g>
      <g id="art-目标" transform="scale(3)" shapeRendering="crispEdges">
        <path fill="#ff8c44" d="M1 6H5V4H6V2H7V1H9V3H10V5H11V6H15V9H13V11H12V15H10V14H8V13H7V14H5V15H3V11H4V10H2V9H1Z"/>
        <path fill="#ffd64e" d="M1 6H6V4H7V2H9V5H10V6H14V8H12V9H11V13H10V12H8V11H6V12H4V10H5V9H3V8H1Z"/>
        <path fill="#fffad4" d="M3 6H7V4H8V7H6V8H3Z"/>
      </g>
    </defs>
  </svg>
  const [ice, violet, , silver, , gold] = colors
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      <linearGradient id="art-alloy" x1="20%" y1="0%" x2="80%" y2="100%">
        <stop stopColor={silver} /><stop offset=".15" stopColor="#fff" />
        <stop offset=".36" stopColor="#262937" /><stop offset=".52" stopColor={violet} />
        <stop offset=".64" stopColor="#fff" /><stop offset=".86" stopColor="#343747" />
        <stop offset="1" stopColor={silver} />
      </linearGradient>
      <linearGradient id="art-vein">
        <stop stopColor="#734619" /><stop offset=".32" stopColor={gold} />
        <stop offset=".53" stopColor="#fff8dc" /><stop offset=".75" stopColor={gold} />
        <stop offset="1" stopColor="#ac6920" />
      </linearGradient>
      {view === 'morph' ? <>
        <radialGradient id="art-pearl" cx=".35" cy=".22" r=".8">
          <stop stopColor="#fff" /><stop offset=".22" stopColor="#fff1bd" />
          <stop offset=".43" stopColor={gold} /><stop offset=".78" stopColor="#54300d" />
          <stop offset=".92" stopColor="#38200c" /><stop offset="1" stopColor={gold} />
        </radialGradient>
        <g id="art-小事" fill="none" stroke={ice}>
          <ellipse cx="24" cy="24" rx="21" ry="10" transform="rotate(-34 24 24)" strokeWidth="1.7"/>
          <ellipse cx="24" cy="24" rx="21" ry="13" transform="rotate(16 24 24)" stroke={silver}/>
          <ellipse cx="24" cy="24" rx="11" ry="20" transform="rotate(30 24 24)" opacity=".72"/>
          <circle cx="34" cy="11" r="2.6" fill="white"/>
          <circle cx="11" cy="31" r="2" fill={ice}/>
        </g>
        <g id="art-大事" strokeWidth=".75">
          <path d="M5 32C1 14 19 2 33 7C43 10 46 24 39 34L30 35C42 17 26 8 15 25Z"
            fill="url(#art-alloy)" stroke={ice}/>
          <path d="M5 32C11 38 16 8 32 7C23 12 36 33 14 39Q7 40 5 32Z"
            fill="url(#art-alloy)" stroke="#eeeaff"/>
          <path d="M14 39C30 39 27 21 43 20C39 24 46 34 35 39Q26 44 14 39Z"
            fill="url(#art-alloy)" stroke={silver}/>
          <path d="M7 35C18 34 24 9 32 7M19 40Q27 40 34 29T42 21" stroke="white" fill="none"/>
        </g>
        <g id="art-目标">
          <ellipse cx="24" cy="24" rx="17" ry="20" transform="rotate(32 24 24)" fill="none" stroke={silver}/>
          <ellipse cx="24" cy="24" rx="22" ry="8" transform="rotate(-26 24 24)" fill="none" stroke={gold}/>
          <circle cx="24" cy="24" r="13.5" fill="url(#art-pearl)" stroke="url(#art-vein)"/>
          <path d="M4 33.7C9 44 49 24 44 14.3" stroke="url(#art-vein)" strokeWidth="2.4" fill="none"/>
          <circle cx="40" cy="23" r="2.4" fill="#fff4cd" stroke={gold}/>
        </g>
      </> : <>
        <g id="art-bed" strokeLinejoin="round">
          <path d="M3 26L23 18L45 26V36L25 44L3 36Z" fill="#1d2028" stroke="#767983"/>
          <path d="M3 30L25 38L45 30M3 34L25 42L45 34" stroke="url(#art-vein)" fill="none"/>
          <path d="M3 26L23 18L45 26L25 34Z" fill="#484c58" stroke={silver}/>
        </g>
        <g id="art-小事">
          <use href="#art-bed"/>
          <path d="M6 26L14 22L19 16L26 21L31 19L42 26L25 32Z" fill="url(#art-alloy)"/>
          <path d="M6 26L17 24L24 26L31 22L42 26" stroke="url(#art-vein)" strokeWidth="1.6" fill="none"/>
        </g>
        <g id="art-大事">
          <use href="#art-bed"/>
          <path d="M5 26L16 12L22 19L30 9L43 26L25 33Z" fill="url(#art-alloy)" stroke={silver}/>
          <path d="M16 12L13 24L22 19L17 30L30 9L27 20L42 26L25 33L5 26Z" fill="#191d27" opacity=".78"/>
          <path d="M5 26L16 12L22 19L30 9L35 21L42 26M17 30L22 19" stroke="url(#art-vein)" strokeWidth="1.6" fill="none"/>
        </g>
        <g id="art-目标">
          <use href="#art-bed"/>
          <path d="M4 26L15 17L18 18L25 3L34 19L37 18L44 26L25 34Z" fill="url(#art-vein)" stroke={gold}/>
          <path d="M25 3L22 19L15 26L5 26L15 17L18 18ZM25 3L35 24L25 34L30 23Z" fill="#563415"/>
          <path d="M12 26L19 19L25 3L27 16L33 22M25 3L22 22L19 25" fill="none" stroke="#fff3bf" strokeWidth="1.5"/>
        </g>
      </>}
    </defs>
  </svg>
}
