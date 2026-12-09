import SwiftUI
import AVFoundation

public struct QrScannerSheetView: View {
    public let onScanned: (String) -> Void
    public let onCancel: () -> Void

    public var body: some View {
        ZStack(alignment: .top) {
            QrCameraPreview(onCodeFound: onScanned)
                .ignoresSafeArea()

            HStack {
                Text("扫码连接电脑端 · 24H")
                    .font(.system(size: 15, weight: .bold, design: .monospaced))
                    .foregroundColor(KonbiniColors.warmLamp)
                Spacer()
                Button {
                    onCancel()
                } label: {
                    Text("退出扫描")
                        .font(.system(size: 13, weight: .heavy, design: .monospaced))
                        .foregroundColor(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(KonbiniColors.stampCoral)
                        .overlay(Rectangle().stroke(KonbiniColors.registerBorder, lineWidth: 2))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)
            .padding(.top, 54)
            .padding(.bottom, 14)
            .background(Color(hex: 0x0B1022, alpha: 0.88))
        }
        .background(Color(hex: 0x0B1022))
    }
}

private struct QrCameraPreview: UIViewControllerRepresentable {
    let onCodeFound: (String) -> Void

    func makeUIViewController(context: Context) -> QrScannerController {
        let vc = QrScannerController()
        vc.onCodeFound = onCodeFound
        return vc
    }

    func updateUIViewController(_ uiViewController: QrScannerController, context: Context) {}
}

private final class QrScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCodeFound: ((String) -> Void)?
    private let session = AVCaptureSession()
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var handled = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.04, green: 0.06, blue: 0.13, alpha: 1)
        configureCamera()
    }

    private func configureCamera() {
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            return
        }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { return }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        output.metadataObjectTypes = [.qr]

        let preview = AVCaptureVideoPreviewLayer(session: session)
        preview.frame = view.layer.bounds
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        self.previewLayer = preview

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.session.startRunning()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if session.isRunning {
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                self?.session.stopRunning()
            }
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !handled,
              let obj = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              let str = obj.stringValue, !str.isEmpty else {
            return
        }
        handled = true
        session.stopRunning()
        onCodeFound?(str)
    }
}
