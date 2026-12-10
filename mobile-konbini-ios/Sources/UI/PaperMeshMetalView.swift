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
    var isShadowPass: Float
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
    float isShadowPass;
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
    float2 p = (u.isShadowPass > 0.5) ? v.shadowPos : v.pos;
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
    constexpr sampler s(mag_filter::linear, min_filter::linear, address::clamp_to_edge);
    float4 tex = paperTex.sample(s, in.uv);
    if (tex.a < 0.01) {
        discard_fragment();
    }

    if (u.isShadowPass > 0.5) {
        float a = tex.a * u.shadowAlpha * u.fadeAlpha;
        return float4(0.015 * a, 0.025 * a, 0.065 * a, a);
    }

    float sh = in.shade;
    if (!isFront) {
        // Curled-over paper underside: warm off-white matte thermal paper back with subtle ink bleed
        float3 unpremul = tex.rgb / max(tex.a, 0.001);
        float3 backPaper = mix(float3(0.93, 0.90, 0.82), unpremul, 0.14);
        float3 shadedBack = backPaper * float3(sh * 0.94, sh * 0.93, sh * 0.91);
        float a = tex.a * u.fadeAlpha;
        return float4(shadedBack * a, a);
    }

    float3 lit = tex.rgb * float3(sh, sh * 0.992, sh * 0.975) * u.fadeAlpha;
    return float4(lit, tex.a * u.fadeAlpha);
}
"""

/// Native Metal 120fps 3D curved thermal paper mesh view.
/// Renders BOTH curved drop shadow and physically lit front/back paper mesh directly on GPU.
public struct PaperMeshMetalView: UIViewRepresentable {
    public let cgImage: CGImage
    public let mesh: PaperMeshResult
    public let fadeAlpha: Float
    public let padX: CGFloat
    public let padTop: CGFloat

    public init(
        cgImage: CGImage,
        mesh: PaperMeshResult,
        fadeAlpha: Float,
        padX: CGFloat,
        padTop: CGFloat
    ) {
        self.cgImage = cgImage
        self.mesh = mesh
        self.fadeAlpha = fadeAlpha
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
            mesh: mesh,
            fadeAlpha: fadeAlpha,
            padX: Float(padX),
            padTop: Float(padTop)
        )
        uiView.setNeedsDisplay()
    }

    public final class Coordinator: NSObject, MTKViewDelegate {
        private var device: MTLDevice?
        private var queue: MTLCommandQueue?
        private var pipeline: MTLRenderPipelineState?
        private var texture: MTLTexture?
        private var cachedImageId: ObjectIdentifier?
        private var indexBuffer: MTLBuffer?
        private var indexCount: Int = 0
        private var cachedCols: Int = -1
        private var cachedRows: Int = -1

        private var gpuVertices: [GPUPaperVertex] = []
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
            self.pipeline = try? device.makeRenderPipelineState(descriptor: desc)
        }

        func update(cgImage: CGImage, mesh: PaperMeshResult, fadeAlpha: Float, padX: Float, padTop: Float) {
            self.fadeAlpha = fadeAlpha
            self.shadowAlpha = Float(min(0.46, max(0.0, mesh.bendEnergy * 0.42)))
            self.padX = padX
            self.padTop = padTop

            let imgId = ObjectIdentifier(cgImage)
            if cachedImageId != imgId {
                self.texture = buildTexture(from: cgImage)
                self.cachedImageId = imgId
            }

            if cachedCols != mesh.cols || cachedRows != mesh.rows {
                buildIndexBuffer(cols: mesh.cols, rows: mesh.rows)
                cachedCols = mesh.cols
                cachedRows = mesh.rows
            }

            gpuVertices.removeAll(keepingCapacity: true)
            gpuVertices.reserveCapacity(mesh.vertices.count)
            for v in mesh.vertices {
                gpuVertices.append(GPUPaperVertex(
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

        private func buildIndexBuffer(cols: Int, rows: Int) {
            guard let device else { return }
            let countX = cols + 1
            var indices: [UInt16] = []
            indices.reserveCapacity(cols * rows * 6)
            for j in 0..<rows {
                for i in 0..<cols {
                    let tl = UInt16(j * countX + i)
                    let tr = tl + 1
                    let bl = UInt16((j + 1) * countX + i)
                    let br = bl + 1
                    indices.append(contentsOf: [tl, bl, tr, tr, bl, br])
                }
            }
            self.indexCount = indices.count
            self.indexBuffer = device.makeBuffer(
                bytes: indices,
                length: indices.count * MemoryLayout<UInt16>.stride,
                options: .storageModeShared
            )
        }

        public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

        public func draw(in view: MTKView) {
            guard let device,
                  let queue,
                  let pipeline,
                  let texture,
                  let indexBuffer,
                  !gpuVertices.isEmpty,
                  let passDesc = view.currentRenderPassDescriptor,
                  let drawable = view.currentDrawable,
                  let cmd = queue.makeCommandBuffer(),
                  let enc = cmd.makeRenderCommandEncoder(descriptor: passDesc) else {
                return
            }

            let viewW = Float(max(1.0, view.bounds.width))
            let viewH = Float(max(1.0, view.bounds.height))

            guard let vertBuf = device.makeBuffer(
                bytes: gpuVertices,
                length: gpuVertices.count * MemoryLayout<GPUPaperVertex>.stride,
                options: .storageModeShared
            ) else {
                enc.endEncoding()
                return
            }

            enc.setRenderPipelineState(pipeline)
            enc.setVertexBuffer(vertBuf, offset: 0, index: 0)
            enc.setFragmentTexture(texture, index: 0)

            // Pass 1: Curved drop shadow matching deformed paper silhouette
            if shadowAlpha > 0.01 {
                var shadowUniforms = GPUUniforms(
                    viewW: viewW,
                    viewH: viewH,
                    padX: padX,
                    padTop: padTop,
                    fadeAlpha: fadeAlpha,
                    shadowAlpha: shadowAlpha,
                    isShadowPass: 1.0,
                    pad: 0
                )
                enc.setVertexBytes(&shadowUniforms, length: MemoryLayout<GPUUniforms>.stride, index: 1)
                enc.setFragmentBytes(&shadowUniforms, length: MemoryLayout<GPUUniforms>.stride, index: 1)
                enc.setCullMode(.none)
                enc.drawIndexedPrimitives(
                    type: .triangle,
                    indexCount: indexCount,
                    indexType: .uint16,
                    indexBuffer: indexBuffer,
                    indexBufferOffset: 0
                )
            }

            // Pass 2: Curved 3D thermal receipt surface (front ink + curled backside underside)
            var paperUniforms = GPUUniforms(
                viewW: viewW,
                viewH: viewH,
                padX: padX,
                padTop: padTop,
                fadeAlpha: fadeAlpha,
                shadowAlpha: shadowAlpha,
                isShadowPass: 0.0,
                pad: 0
            )
            enc.setVertexBytes(&paperUniforms, length: MemoryLayout<GPUUniforms>.stride, index: 1)
            enc.setFragmentBytes(&paperUniforms, length: MemoryLayout<GPUUniforms>.stride, index: 1)
            enc.setCullMode(.none)
            enc.drawIndexedPrimitives(
                type: .triangle,
                indexCount: indexCount,
                indexType: .uint16,
                indexBuffer: indexBuffer,
                indexBufferOffset: 0
            )

            enc.endEncoding()
            cmd.present(drawable)
            cmd.commit()
        }
    }
}
