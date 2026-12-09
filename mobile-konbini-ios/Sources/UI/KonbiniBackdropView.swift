import SwiftUI

public struct KonbiniBackdropView: View {
    public var weatherMood: NightWeatherMood

    public init(weatherMood: NightWeatherMood) {
        self.weatherMood = weatherMood
    }

    public var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            let rainPhase = (t / 1.9).truncatingRemainder(dividingBy: 1.0)
            let glowPulse = (t / 4.2) * 2.0 * .pi

            Canvas { ctx, size in
                let w = size.width
                let h = size.height
                let px = min(6.0, max(3.0, w / 96.0))
                func snap(_ v: Double) -> Double { floor(v / px) * px }

                // 1. Deep rainy night sky
                ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(KonbiniColors.nightSkyDeep))

                // 2. Storefront window band
                let windowTop = snap(h * 0.02)
                let windowBottom = snap(h * 0.36)
                let windowH = max(px * 8, windowBottom - windowTop)
                ctx.fill(Path(CGRect(x: 0, y: windowTop, width: w, height: windowH)), with: .color(KonbiniColors.nightWindow))

                // Distant pixel skyline
                let buildingHeights: [Double] = [0.45, 0.72, 0.38, 0.85, 0.56, 0.68, 0.42, 0.78, 0.50, 0.62]
                let bw = snap(w / Double(buildingHeights.count))
                for (idx, ratio) in buildingHeights.enumerated() {
                    let bh = snap(windowH * ratio * 0.75)
                    let bx = Double(idx) * bw
                    let by = windowBottom - bh
                    ctx.fill(Path(CGRect(x: bx, y: by, width: max(1, bw - px), height: bh)), with: .color(Color(hex: 0x0C1226)))
                    var wy = by + px * 2
                    var row = 0
                    while wy < windowBottom - px * 2 {
                        if (idx * 7 + row * 13) % 3 == 0 {
                            ctx.fill(Path(CGRect(x: bx + px * 2, y: wy, width: px * 1.4, height: px * 1.4)), with: .color(Color(hex: 0xFFD580, alpha: 0.45)))
                        }
                        if (idx * 5 + row * 11) % 4 == 1 {
                            ctx.fill(Path(CGRect(x: bx + bw - px * 4, y: wy, width: px * 1.4, height: px * 1.4)), with: .color(Color(hex: 0x60A5FA, alpha: 0.32)))
                        }
                        wy += px * 3
                        row += 1
                    }
                }

                // 24H Konbini neon awning stripes
                let pulseAlpha = 0.82 + 0.14 * sin(glowPulse)
                let stripeY = windowTop + px * 2
                ctx.fill(Path(CGRect(x: 0, y: stripeY, width: w, height: px * 1.4)), with: .color(Color(hex: 0xFF6B35, alpha: pulseAlpha)))
                ctx.fill(Path(CGRect(x: 0, y: stripeY + px * 2, width: w, height: px * 1.1)), with: .color(Color(hex: 0x2EC4B6, alpha: pulseAlpha * 0.9)))
                ctx.fill(Path(CGRect(x: 0, y: stripeY + px * 3.5, width: w, height: px * 2.5)), with: .color(Color(hex: 0xFFE4A8, alpha: 0.22)))

                // Pixel raindrops or starry clear night
                if weatherMood == .clearNight {
                    for i in 0..<24 {
                        let sx = snap(Double((i * 37 + 13) % 97) / 97.0 * w)
                        let sy = snap(windowTop + px * 5 + Double((i * 29 + 7) % 61) / 61.0 * (windowH * 0.55))
                        let twinkle = 0.35 + 0.55 * ((sin(glowPulse + Double(i) * 0.9) + 1.0) * 0.5)
                        ctx.fill(Path(CGRect(x: sx, y: sy, width: px, height: px)), with: .color(Color(hex: 0xFFF3C4, alpha: twinkle)))
                    }
                } else {
                    let dropCount = weatherMood == .drizzle ? 38 : 26
                    let baseColor = weatherMood == .mistyDawn
                        ? Color(hex: 0xA5C4E8, alpha: 0.28)
                        : Color(hex: 0x7DD3FC, alpha: 0.42)
                    for i in 0..<dropCount {
                        let seedX = Double((i * 43 + 17) % 100) / 100.0
                        let seedY = Double((i * 61 + 11) % 100) / 100.0
                        let fall = (seedY + rainPhase * (1.0 + Double(i % 3) * 0.35)).truncatingRemainder(dividingBy: 1.0)
                        let rx = snap((seedX - fall * 0.14 + 1.0).truncatingRemainder(dividingBy: 1.0) * w)
                        let ry = snap(windowTop + px * 4 + fall * (windowH - px * 6))
                        ctx.fill(Path(CGRect(x: rx, y: ry, width: px * 0.8, height: px * 2.8)), with: .color(baseColor))
                    }
                }

                // Mullions
                ctx.fill(Path(CGRect(x: snap(w * 0.33), y: windowTop, width: px * 1.5, height: windowH)), with: .color(Color(hex: 0x1D2745)))
                ctx.fill(Path(CGRect(x: snap(w * 0.67), y: windowTop, width: px * 1.5, height: windowH)), with: .color(Color(hex: 0x1D2745)))
                ctx.fill(Path(CGRect(x: 0, y: windowBottom, width: w, height: px * 2)), with: .color(Color(hex: 0x283559)))

                // 3. Warm-lit merchandise shelves
                let shelfZoneTop = windowBottom + px * 2
                let shelfZoneBottom = snap(h * 0.82)
                ctx.fill(Path(CGRect(x: 0, y: shelfZoneTop, width: w, height: max(0, shelfZoneBottom - shelfZoneTop))), with: .color(Color(hex: 0x161A2B)))

                let lampCenters: [Double] = [0.20, 0.50, 0.80]
                for frac in lampCenters {
                    let lx = snap(w * frac)
                    ctx.fill(Path(CGRect(x: lx - px * 6, y: shelfZoneTop + px, width: px * 12, height: px * 1.5)), with: .color(KonbiniColors.warmLamp.opacity(0.85)))
                    for band in 1...6 {
                        let spread = px * Double(6 + band * 4)
                        let bandH = snap((shelfZoneBottom - shelfZoneTop) / 7.0)
                        let alpha = max(0.018, 0.12 - Double(band) * 0.016) * (0.92 + 0.08 * sin(glowPulse))
                        ctx.fill(Path(CGRect(x: lx - spread, y: shelfZoneTop + px * 2 + Double(band - 1) * bandH, width: spread * 2, height: bandH)), with: .color(KonbiniColors.shelfWarmGlow.opacity(alpha)))
                    }
                }

                let palette: [UInt32] = [0xFF9F43, 0x54A0FF, 0xFF6B6B, 0x1DD1A1, 0xFFE082, 0xC8D6E5]
                let rowGap = snap((shelfZoneBottom - shelfZoneTop - px * 8) / 3.0)
                for r in 0..<3 {
                    let shelfY = shelfZoneTop + px * 7 + Double(r) * rowGap
                    ctx.fill(Path(CGRect(x: px * 3, y: shelfY, width: w - px * 6, height: px * 1.6)), with: .color(Color(hex: 0x282E45)))
                    ctx.fill(Path(CGRect(x: px * 3, y: shelfY - px, width: w - px * 6, height: px)), with: .color(KonbiniColors.shelfWarmGlow.opacity(0.25)))
                    var ix = px * 5
                    var col = 0
                    while ix < w - px * 9 {
                        let itemW = px * Double(2 + (r + col) % 2)
                        let itemH = px * Double(3 + ((r * 3 + col * 5) % 3))
                        let c = palette[(r * 5 + col * 3) % palette.count]
                        ctx.fill(Path(CGRect(x: ix, y: shelfY - itemH, width: itemW, height: itemH)), with: .color(Color(hex: c, alpha: 0.34)))
                        ctx.fill(Path(CGRect(x: ix, y: shelfY - itemH, width: itemW, height: px * 0.8)), with: .color(Color(hex: 0xFFF5DC, alpha: 0.26)))
                        ix += itemW + px * (1.8 + Double((col + r) % 2))
                        col += 1
                    }
                }

                // Oden steam
                let steamBaseX = snap(w * 0.14)
                let steamBaseY = snap(h * 0.77)
                for s in 0..<4 {
                    let rise = (rainPhase + Double(s) * 0.25).truncatingRemainder(dividingBy: 1.0)
                    let sx = snap(steamBaseX + sin(rise * 6.28 + Double(s)) * px * 1.6)
                    let sy = snap(steamBaseY - rise * px * 11)
                    ctx.fill(Path(CGRect(x: sx, y: sy, width: px * 1.6, height: px * 1.6)), with: .color(Color(hex: 0xFFF1D0, alpha: (1.0 - rise) * 0.24)))
                }

                // 4. Counter tabletop
                ctx.fill(Path(CGRect(x: 0, y: shelfZoneBottom, width: w, height: max(0, h - shelfZoneBottom))), with: .color(KonbiniColors.counterWood))
                ctx.fill(Path(CGRect(x: 0, y: shelfZoneBottom, width: w, height: px * 1.4)), with: .color(Color(hex: 0x3E4969)))

                // 5. Subtle scanlines
                var y = 0.0
                let step = max(4.0, px * 1.2)
                while y < h {
                    ctx.fill(Path(CGRect(x: 0, y: y, width: w, height: 1.5)), with: .color(Color.black.opacity(0.06)))
                    y += step
                }
            }
            .ignoresSafeArea()
        }
    }
}
