import Combine
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Transparent Share Extension ("时屿黑洞") for both screenshots/images and selected text.
/// Floats the pure cardless small black hole directly over the host app (WeChat, QQ, Safari, Photos, Notes).
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private var hostingController: UIHostingController<ShareBlackHoleRootView>?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear

        let model = ShareExtensionModel(
            extensionContext: extensionContext,
            onDismiss: { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
            },
            onOpenMainApp: { [weak self] url in
                self?.openContainerURL(url)
            }
        )
        let rootView = ShareBlackHoleRootView(model: model)
        let host = UIHostingController(rootView: rootView)
        host.view.backgroundColor = .clear
        addChild(host)
        host.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        host.didMove(toParent: self)
        hostingController = host
        model.loadSharedPayload()
    }

    private func openContainerURL(_ url: URL) {
        var responder: UIResponder? = self
        let selector = sel_registerName("openURL:")
        while let current = responder {
            if current.responds(to: selector) {
                _ = current.perform(selector, with: url)
                break
            }
            responder = current.next
        }
    }
}

@MainActor
final class ShareExtensionModel: ObservableObject {
    @Published var photo: UIImage? = nil
    @Published var text: String? = nil
    @Published var loading: Bool = true
    @Published var running: Bool = false
    @Published var entries: [CaptureEntry]? = nil
    @Published var recognizedText: String = ""
    @Published var engineLabel: String = ""
    @Published var errorMessage: String? = nil

    private weak var extensionContext: NSExtensionContext?
    private let onDismiss: () -> Void
    private let onOpenMainApp: (URL) -> Void
    private let store = LocalStore()
    private let engine = CaptureAssistantEngine()

    init(
        extensionContext: NSExtensionContext?,
        onDismiss: @escaping () -> Void,
        onOpenMainApp: @escaping (URL) -> Void
    ) {
        self.extensionContext = extensionContext
        self.onDismiss = onDismiss
        self.onOpenMainApp = onOpenMainApp
    }

    func dismiss() {
        onDismiss()
    }

    func loadSharedPayload() {
        guard let items = extensionContext?.inputItems as? [NSExtensionItem] else {
            loading = false
            errorMessage = "未收到图片或文字"
            return
        }
        let providers = items.flatMap { $0.attachments ?? [] }
        if let imgProvider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }) {
            imgProvider.loadItem(forTypeIdentifier: UTType.image.identifier, options: nil) { [weak self] item, _ in
                let loaded: UIImage?
                if let image = item as? UIImage {
                    loaded = image
                } else if let url = item as? URL, let data = try? Data(contentsOf: url) {
                    loaded = UIImage(data: data)
                } else if let data = item as? Data {
                    loaded = UIImage(data: data)
                } else {
                    loaded = nil
                }
                Task { @MainActor in
                    self?.loading = false
                    if let loaded {
                        self?.photo = loaded
                    } else {
                        self?.errorMessage = "无法读取图片"
                    }
                }
            }
            return
        }
        if let txtProvider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) }) {
            txtProvider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { [weak self] item, _ in
                let raw = (item as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
                Task { @MainActor in
                    self?.loading = false
                    if let raw, !raw.isEmpty {
                        self?.text = String(raw.prefix(8000))
                    } else {
                        self?.errorMessage = "未读取到文字内容"
                    }
                }
            }
            return
        }
        loading = false
        errorMessage = "仅支持图片或文字"
    }

    func swallowImage(_ image: UIImage) {
        running = true
        errorMessage = nil
        let atMs = Int64(Date().timeIntervalSince1970 * 1000)
        Task {
            let ocr = (try? await VisionTextReader.recognizeText(from: image)) ?? ""
            if ocr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                running = false
                entries = []
                errorMessage = "没读到清晰文字，请裁剪正文后再试"
                return
            }
            let analysis = await engine.analyze(text: ocr, isImage: true, atMs: atMs, useDesktop: false)
            let list = analysis.drafts.map { draft in
                CaptureEntry(
                    source: "截图",
                    engine: analysis.engine,
                    received: atMs,
                    draft: draft,
                    reason: draft.deadline ? "仅有截止时间，请核对时段" : "请核对时间和地点"
                )
            }
            recognizedText = ocr
            engineLabel = analysis.engine
            entries = list
            running = false
        }
    }

    func swallowText(_ raw: String) {
        running = true
        errorMessage = nil
        let atMs = Int64(Date().timeIntervalSince1970 * 1000)
        Task {
            let analysis = await engine.analyze(text: raw, isImage: false, atMs: atMs, useDesktop: false)
            let list = analysis.drafts.map { draft in
                CaptureEntry(
                    source: "文字",
                    engine: analysis.engine,
                    received: atMs,
                    draft: draft,
                    reason: draft.deadline ? "仅有截止时间，请核对时段" : "请核对时间和地点"
                )
            }
            recognizedText = raw
            engineLabel = analysis.engine
            entries = list
            running = false
        }
    }

    func confirmEntry(_ entry: CaptureEntry) {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let state = store.loadState()
        let book = store.loadCaptureBook()
        let (nextBook, updated) = book.place(entry: entry, events: state.events, nowMs: nowMs)
        if updated.state == .added {
            store.saveCaptureBook(nextBook)
        }
        entries = entries?.map { $0.id == entry.id ? updated : $0 }
    }

    func handoffToMainApp() {
        var components = URLComponents()
        components.scheme = "shiyu"
        components.host = "capture"
        if !recognizedText.isEmpty {
            components.queryItems = [URLQueryItem(name: "text", value: String(recognizedText.prefix(2000)))]
        }
        if let url = components.url {
            onOpenMainApp(url)
        }
        onDismiss()
    }
}

private struct ShareBlackHoleRootView: View {
    @ObservedObject var model: ShareExtensionModel
    @State private var showOriginal = false

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Color.black.opacity(model.entries != nil ? 0.42 : 0.001)
                .ignoresSafeArea()
                .onTapGesture { model.dismiss() }

            if let entries = model.entries {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(model.errorMessage ?? (entries.isEmpty ? "没有待加入的日程" : "找到 \(entries.count) 项安排"))
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundColor(AppColors.textPrimary)
                        Spacer()
                        Button(action: model.dismiss) {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 20))
                                .foregroundColor(AppColors.textSecondary)
                        }
                    }
                    if !model.engineLabel.isEmpty {
                        Text(model.engineLabel)
                            .font(.system(size: 12))
                            .foregroundColor(AppColors.textSecondary)
                    }
                    ScrollView {
                        VStack(spacing: 10) {
                            ForEach(entries) { entry in
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(entry.draft.title)
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundColor(AppColors.textPrimary)
                                    if let slot = entry.toScheduleItem() {
                                        Text("\(slot.timeRangeText)\(entry.draft.location.isEmpty ? "" : " · \(entry.draft.location)")")
                                            .font(.system(size: 13))
                                            .foregroundColor(AppColors.textSecondary)
                                    }
                                    HStack {
                                        Text(entry.state == .added ? "已加入日程" : entry.reason)
                                            .font(.system(size: 12))
                                            .foregroundColor(entry.state == .added ? AppColors.success : AppColors.warning)
                                        Spacer()
                                        if entry.state == .review {
                                            Button("加入日程") { model.confirmEntry(entry) }
                                                .font(.system(size: 13, weight: .semibold))
                                                .foregroundColor(AppColors.primary)
                                        }
                                    }
                                }
                                .padding(12)
                                .background(AppColors.cardSurface)
                                .cornerRadius(14)
                            }
                            if !model.recognizedText.isEmpty {
                                Button(showOriginal ? "收起原文" : "查看原文") { showOriginal.toggle() }
                                    .font(.system(size: 12))
                                    .foregroundColor(AppColors.primary)
                                if showOriginal {
                                    Text(model.recognizedText)
                                        .font(.system(size: 12))
                                        .foregroundColor(AppColors.textSecondary)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                            }
                        }
                    }
                    .frame(maxHeight: 320)

                    HStack(spacing: 10) {
                        if !model.recognizedText.isEmpty {
                            Button("交由时屿电脑 AI 解析") { model.handoffToMainApp() }
                                .font(.system(size: 13, weight: .medium))
                                .foregroundColor(AppColors.primary)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 10)
                                .background(AppColors.primarySoft)
                                .cornerRadius(12)
                        }
                        Button("完成") { model.dismiss() }
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(AppColors.onPrimary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(AppColors.primary)
                            .cornerRadius(12)
                    }
                }
                .padding(18)
                .background(AppColors.bgCanvas)
                .cornerRadius(24)
                .overlay(RoundedRectangle(cornerRadius: 24).stroke(AppColors.cardBorderStrong, lineWidth: 1))
                .padding(14)
            } else if model.running || model.loading {
                HStack(spacing: 8) {
                    BlackHoleOrbView(agitation: 0.78)
                        .frame(width: 34, height: 28)
                    Text(model.loading ? "正在打开…" : "小黑洞解析中…")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundColor(AppColors.textPrimary)
                    Button(action: model.dismiss) {
                        Image(systemName: "xmark")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(AppColors.textSecondary)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(Color(hex: 0x091024, alpha: 0.84))
                .clipShape(Capsule())
                .padding(.trailing, 14)
                .padding(.bottom, 120)
            } else if let err = model.errorMessage {
                HStack(spacing: 8) {
                    Text(err)
                        .font(.system(size: 13))
                        .foregroundColor(AppColors.warning)
                    Button("关闭", action: model.dismiss)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(AppColors.primary)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color(hex: 0x091024, alpha: 0.88))
                .clipShape(Capsule())
                .padding(.trailing, 14)
                .padding(.bottom, 120)
            } else {
                // Pure cardless floating black hole drop right over the host app!
                BlackHoleDropView(
                    photo: model.photo,
                    text: model.text,
                    mode: .local,
                    holeOnRight: true,
                    onClose: model.dismiss,
                    onSubmitImage: { img, _ in model.swallowImage(img) },
                    onSubmitText: { txt, _ in model.swallowText(txt) }
                )
                .padding(.trailing, 8)
                .padding(.bottom, 116)
            }
        }
        .background(Color.clear)
    }
}
