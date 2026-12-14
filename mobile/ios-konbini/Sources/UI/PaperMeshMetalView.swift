import SwiftUI
import Metal
import MetalKit
import UIKit

private struct GPUPaperVertex {
    var posX: Float
    var posY: Float
    var shadowX: Float
    var shadowY: Float
    var u: Float
    var v: Float
    var shade: Float
    var pad: Float
}

private struct GPUUniforms {
    var viewW: Float
    var viewH: Float
    var padX: Float
    var padTop: Float
    var fadeAlpha: Float
    var shadowAlpha: Float
    /// 0 = paper surface, 1 = shadow silhouette, 2 = white cellulose pulp rim
    var passMode: Float
    var pad: Float
}

private let kKonbiniPaperMetalShader = """
#include <metal_stdlib>
using namespace metal;

struct GPUPaperVertex {
    float2 pos;
    float2 shadowPos;
    float2 uv;
    float shade;
    float pad;
};

struct GPUUniforms {
    float viewW;
    float viewH;
    float padX;
    float padTop;
    float fadeAlpha;
    float shadowAlpha;
    float passMode;
    float pad;
};

struct Varyings {
    float4 position [[position]];
    float2 uv;
    float shade;
};

vertex Varyings konbini_paper_vert(
    const device GPUPaperVertex* verts [[buffer(0)]],
    constant GPUUniforms& u [[buffer(1)]],
    uint vid [[vertex_id]]
) {
    GPUPaperVertex v = verts[vid];
    float2 p = (u.passMode > 0.5 && u.passMode < 1.5) ? v.shadowPos : v.pos;
    float nx = ((p.x + u.padX) / max(1.0, u.viewW)) * 2.0 - 1.0;
    float ny = 1.0 - ((p.y + u.padTop) / max(1.0, u.viewH)) * 2.0;

    Varyings out;
    out.position = float4(nx, ny, 0.0, 1.0);
    out.uv = v.uv;
    out.shade = v.shade;
    return out;
}

fragment float4 konbini_paper_frag(
    Varyings in [[stage_in]],
    constant GPUUniforms& u [[buffer(1)]],
    texture2d<float> paperTex [[texture(0)]],
    bool isFront [[front_facing]]
) {
    // Pass 2: Crisp 3D white cellulose pulp fiber rim along torn edges
    if (u.passMode > 1.5) {
        float a = 0.94 * u.fadeAlpha;
        float3 pulp = float3(1.0, 0.99, 0.955) * in.shade;
        return float4(pulp * a, a);
    }

    constexpr sampler s(mag_filter::linear, min_filter::linear, address::clamp_to_edge);
    float4 tex = paperTex.sample(s, in.uv);
    if (tex.a < 0.01) {
        discard_fragment();
    }

    // Pass 1: Curved drop shadow silhouette
    if (u.passMode > 0.5) {
        float a = tex.a * u.shadowAlpha * u.fadeAlpha;
        return float4(0.015 * a, 0.025 * a, 0.065 * a, a);
    }

    float sh = in.shade;
    if (!isFront) {
        // Curled-over paper underside: matte thermal cream-beige with subtle ink bleed
        float3 unpremul = tex.rgb / max(tex.a, 0.001);
        float3 backPaper = mix(float3(0.935, 0.908, 0.840), unpremul, 0.11);
        float3 shadedBack = backPaper * float3(sh * 0.95, sh * 0.94, sh * 0.92);
        float a = tex.a * u.fadeAlpha;
        return float4(shadedBack * a, a);
    }

    float3 lit = tex.rgb * float3(sh, sh * 0.992, sh * 0.975) * u.fadeAlpha;
    return float4(lit, tex.a * u.fadeAlpha);
}
"""

/// Native Metal 120fps 3D polygon-fracture and curved paper renderer.
/// Draws stencil-guarded drop shadows, painter-sorted two-sided front/back paper triangles,
/// and 3D white cellulose pulp rim triangles cleanly on GPU.
public struct PaperMeshMetalView: UIViewRepresentable {
    public let cgImage: CGImage
    public let frame: TearRenderFrame
    public let padX: CGFloat
    public let padTop: CGFloat

    public init(
        cgImage: CGImage,
        frame: TearRenderFrame,
        padX: CGFloat,
        padTop: CGFloat
    ) {
        self.cgImage = cgImage
        self.frame = frame
        self.padX = padX
        self.padTop = padTop
    }

    public func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    public func makeUIView(context: Context) -> MTKView {
        let view = MTKView()
        view.device = MTLCreateSystemDefaultDevice()
        view.isOpaque = false
        view.backgroundColor = .clear
        view.layer.isOpaque = false
        view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
        view.colorPixelFormat = .bgra8Unorm
        view.depthStencilPixelFormat = .stencil8
        view.clearStencil = 0
        view.enableSetNeedsDisplay = true
        view.isPaused = true
        view.isUserInteractionEnabled = false
        context.coordinator.setup(device: view.device)
        view.delegate = context.coordinator
        return view
    }

    public func updateUIView(_ uiView: MTKView, context: Context) {
        context.coordinator.update(
            cgImage: cgImage,
            frame: frame,
            padX: Float(padX),
            padTop: Float(padTop)
        )
        uiView.setNeedsDisplay()
    }

    public final class Coordinator: NSObject, MTKViewDelegate {
        private var device: MTLDevice?
        private var queue: MTLCommandQueue?
        private var pipeline: MTLRenderPipelineState?
        private var shadowStencilState: MTLDepthStencilState?
        private var defaultStencilState: MTLDepthStencilState?
        private var texture: MTLTexture?
        private var cachedImageId: ObjectIdentifier?

        private var paperVerts: [GPUPaperVertex] = []
        private var pulpVerts: [GPUPaperVertex] = []
        private var fadeAlpha: Float = 1.0
        private var shadowAlpha: Float = 0.0
        private var padX: Float = 0
        private var padTop: Float = 0

        func setup(device: MTLDevice?) {
            guard let device else { return }
            self.device = device
            self.queue = device.makeCommandQueue()
            guard let lib = try? device.makeLibrary(source: kKonbiniPaperMetalShader, options: nil),
                  let vfn = lib.makeFunction(name: "konbini_paper_vert"),
                  let ffn = lib.makeFunction(name: "konbini_paper_frag") else {
                return
            }
            let desc = MTLRenderPipelineDescriptor()
            desc.vertexFunction = vfn
            desc.fragmentFunction = ffn
            desc.colorAttachments[0].pixelFormat = .bgra8Unorm
            desc.colorAttachments[0].isBlendingEnabled = true
            desc.colorAttachments[0].rgbBlendOperation = .add
            desc.colorAttachments[0].alphaBlendOperation = .add
            desc.colorAttachments[0].sourceRGBBlendFactor = .one
            desc.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
            desc.colorAttachments[0].sourceAlphaBlendFactor = .one
            desc.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha
            desc.stencilAttachmentPixelFormat = .stencil8
            self.pipeline = try? device.makeRenderPipelineState(descriptor: desc)

            // Shadow stencil ensures overlapping curled shadow triangles never double-darken
            let stencilOp = MTLStencilDescriptor()
            stencilOp.stencilCompareFunction = .equal
            stencilOp.stencilFailureOperation = .keep
            stencilOp.depthFailureOperation = .keep
            stencilOp.depthStencilPassOperation = .incrementClamp
            let dsShadow = MTLDepthStencilDescriptor()
            dsShadow.frontFaceStencil = stencilOp
            dsShadow.backFaceStencil = stencilOp
            self.shadowStencilState = device.makeDepthStencilState(descriptor: dsShadow)

            let dsDefault = MTLDepthStencilDescriptor()
            self.defaultStencilState = device.makeDepthStencilState(descriptor: dsDefault)
        }

        func update(cgImage: CGImage, frame: TearRenderFrame, padX: Float, padTop: Float) {
            self.fadeAlpha = frame.globalFade
            self.shadowAlpha = frame.shadowAlpha
            self.padX = padX
            self.padTop = padTop

            let imgId = ObjectIdentifier(cgImage)
            if cachedImageId != imgId {
                self.texture = buildTexture(from: cgImage)
                self.cachedImageId = imgId
            }

            paperVerts.removeAll(keepingCapacity: true)
            paperVerts.reserveCapacity(frame.paperVerts.count)
            for v in frame.paperVerts {
                paperVerts.append(GPUPaperVertex(
                    posX: v.sx,
                    posY: v.sy,
                    shadowX: v.shadowX,
                    shadowY: v.shadowY,
                    u: v.u,
                    v: v.v,
                    shade: v.shade,
                    pad: 0
                ))
            }

            pulpVerts.removeAll(keepingCapacity: true)
            pulpVerts.reserveCapacity(frame.pulpVerts.count)
            for v in frame.pulpVerts {
                pulpVerts.append(GPUPaperVertex(
                    posX: v.sx,
                    posY: v.sy,
                    shadowX: 0,
                    shadowY: 0,
                    u: 0,
                    v: 0,
                    shade: v.shade,
                    pad: 0
                ))
            }
        }

        private func buildTexture(from cgImage: CGImage) -> MTLTexture? {
            guard let device else { return nil }
            let width = cgImage.width
            let height = cgImage.height
            guard width > 0, height > 0 else { return nil }

            let bytesPerRow = width * 4
            var raw = [UInt8](repeating: 0, count: bytesPerRow * height)
            let colorSpace = CGColorSpaceCreateDeviceRGB()
            let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
            guard let ctx = CGContext(
                data: &raw,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: bytesPerRow,
                space: colorSpace,
                bitmapInfo: bitmapInfo
            ) else {
                return nil
            }
            ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

            let desc = MTLTextureDescriptor.texture2DDescriptor(
                pixelFormat: .bgra8Unorm,
                width: width,
                height: height,
                mipmapped: false
            )
            desc.usage = .shaderRead
            guard let tex = device.makeTexture(descriptor: desc) else { return nil }
            tex.replace(
                region: MTLRegionMake2D(0, 0, width, height),
                mipmapLevel: 0,
                withBytes: raw,
                bytesPerRow: bytesPerRow
            )
            return tex
        }

        public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

        public func draw(in view: MTKView) {
            guard let device,
                  let queue,
                  let pipeline,
                  let texture,
                  !paperVerts.isEmpty,
                  let passDesc = view.currentRenderPassDescriptor,
                  let drawable = view.currentDrawable,
                  let cmd = queue.makeCommandBuffer(),
                  let enc = cmd.makeRenderCommandEncoder(descriptor: passDesc) else {
                return
            }

            let viewW = Float(max(1.0, view.bounds.width))
            let viewH = Float(max(1.0, view.bounds.height))

            guard let paperBuf = device.makeBuffer(
                bytes: paperVerts,
                length: paperVerts.count * MemoryLayout<GPUPaperVertex>.stride,
                options: .storageModeShared
            ) else {
                enc.endEncoding()
                return
            }

            enc.setRenderPipelineState(pipeline)
            // Clockwise in NDC matches CCW in Y-down screen coordinates -> exact front_facing test
            enc.setFrontFacing(.clockwise)
            enc.setCullMode(.none)
            enc.setVertexBuffer(paperBuf, offset: 0, index: 0)
            enc.setFragmentTexture(texture, index: 0)

            // Pass 1: Stencil-guarded curved drop shadow (never double-darkens folds)
            if shadowAlpha > 0.01 {
                if let ss = shadowStencilState {
                    enc.setStencilReferenceValue(0)
                    enc.setDepthStencilState(ss)
                }
                var uShadow = GPUUniforms(
                    viewW: viewW, viewH: viewH,
                    padX: padX, padTop: padTop,
                    fadeAlpha: fadeAlpha, shadowAlpha: shadowAlpha,
                    passMode: 1.0, pad: 0
                )
                enc.setVertexBytes(&uShadow, length: MemoryLayout<GPUUniforms>.stride, index: 1)
                enc.setFragmentBytes(&uShadow, length: MemoryLayout<GPUUniforms>.stride, index: 1)
                enc.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: paperVerts.count)
            }

            // Pass 2: Two-sided curved 3D paper surface (sorted back-to-front by Z)
            if let ds = defaultStencilState {
                enc.setDepthStencilState(ds)
            }
            var uPaper = GPUUniforms(
                viewW: viewW, viewH: viewH,
                padX: padX, padTop: padTop,
                fadeAlpha: fadeAlpha, shadowAlpha: shadowAlpha,
                passMode: 0.0, pad: 0
            )
            enc.setVertexBytes(&uPaper, length: MemoryLayout<GPUUniforms>.stride, index: 1)
            enc.setFragmentBytes(&uPaper, length: MemoryLayout<GPUUniforms>.stride, index: 1)
            enc.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: paperVerts.count)

            // Pass 3: 3D White Cellulose Pulp Rim along torn edges
            if !pulpVerts.isEmpty,
               let pulpBuf = device.makeBuffer(
                   bytes: pulpVerts,
                   length: pulpVerts.count * MemoryLayout<GPUPaperVertex>.stride,
                   options: .storageModeShared
               ) {
                enc.setVertexBuffer(pulpBuf, offset: 0, index: 0)
                var uPulp = GPUUniforms(
                    viewW: viewW, viewH: viewH,
                    padX: padX, padTop: padTop,
                    fadeAlpha: fadeAlpha, shadowAlpha: shadowAlpha,
                    passMode: 2.0, pad: 0
                )
                enc.setVertexBytes(&uPulp, length: MemoryLayout<GPUUniforms>.stride, index: 1)
                enc.setFragmentBytes(&uPulp, length: MemoryLayout<GPUUniforms>.stride, index: 1)
                enc.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: pulpVerts.count)
            }

            enc.endEncoding()
            cmd.present(drawable)
            cmd.commit()
        }
    }
}
