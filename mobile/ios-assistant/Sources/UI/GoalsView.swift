import SwiftUI

struct GoalsView: View {
    @ObservedObject var store: ShiyuStore
    @Environment(\.appAppearance) private var appearance
    @State private var newGoalText = ""

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("目标")
                            .font(appearance.bodyFont(21, weight: .semibold))
                            .foregroundColor(AppColors.textPrimary)
                        Text("勾选里程碑推进进度，保持节奏可见")
                            .font(appearance.bodyFont(12.5))
                            .foregroundColor(AppColors.textSecondary)
                    }

                    if store.goals.isEmpty {
                        Text("暂无目标，可在下方输入新目标")
                            .font(appearance.bodyFont(13.5))
                            .foregroundColor(AppColors.textSecondary)
                            .padding(.vertical, 32)
                            .frame(maxWidth: .infinity)
                    } else {
                        ForEach(store.goals) { goal in
                            VStack(alignment: .leading, spacing: 10) {
                                HStack {
                                    Text(goal.categoryLabel)
                                        .font(appearance.bodyFont(11, weight: .semibold))
                                        .foregroundColor(AppColors.primary)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 3)
                                        .background(AppColors.primarySoft)
                                        .clipShape(Capsule())
                                    Text(goal.cycleLabel)
                                        .font(appearance.bodyFont(11.5))
                                        .foregroundColor(AppColors.textSecondary)
                                    Spacer()
                                    Text("\(goal.progressPercent)%")
                                        .font(appearance.monoFont(14, weight: .semibold))
                                        .foregroundColor(goal.progressPercent == 100 ? AppColors.success : AppColors.primary)
                                }

                                Text(goal.title)
                                    .font(appearance.bodyFont(16, weight: .semibold))
                                    .foregroundColor(AppColors.textPrimary)

                                GeometryReader { geo in
                                    ZStack(alignment: .leading) {
                                        Capsule().fill(AppColors.subtleSurface)
                                        Capsule()
                                            .fill(goal.progressPercent == 100 ? AppColors.success : AppColors.primary)
                                            .frame(width: geo.size.width * CGFloat(goal.progressPercent) / 100.0)
                                    }
                                }
                                .frame(height: 6)

                                VStack(spacing: 8) {
                                    ForEach(goal.milestones) { m in
                                        Button {
                                            store.toggleMilestone(goalId: goal.id, milestoneId: m.id)
                                        } label: {
                                            HStack(spacing: 9) {
                                                Image(systemName: m.done ? "checkmark.circle.fill" : "circle")
                                                    .font(.system(size: 16))
                                                    .foregroundColor(m.done ? AppColors.success : AppColors.textMuted)
                                                Text(m.title)
                                                    .font(appearance.bodyFont(13.5))
                                                    .foregroundColor(m.done ? AppColors.textMuted : AppColors.textPrimary)
                                                    .strikethrough(m.done)
                                                    .multilineTextAlignment(.leading)
                                                Spacer()
                                            }
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                            .padding(14)
                            .background(AppColors.cardSurface)
                            .cornerRadius(16)
                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(AppColors.cardBorder, lineWidth: 1))
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 10)
                .padding(.bottom, 16)
            }

            HStack(spacing: 8) {
                TextField("添加新目标…", text: $newGoalText)
                    .font(appearance.bodyFont(13.5))
                    .foregroundColor(AppColors.textPrimary)
                    .submitLabel(.done)
                    .onSubmit(submitGoal)
                Button(action: submitGoal) {
                    Image(systemName: "plus")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(AppColors.onPrimary)
                        .frame(width: 34, height: 34)
                        .background(newGoalText.trimmingCharacters(in: .whitespaces).isEmpty ? AppColors.subtleSurface : AppColors.primary)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(newGoalText.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(Color(hex: 0x0E152C, alpha: 0.92))
            .cornerRadius(20)
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(AppColors.cardBorderStrong, lineWidth: 1))
            .padding(.horizontal, 14)
            .padding(.bottom, 8)
        }
    }

    private func submitGoal() {
        let trimmed = newGoalText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        store.addGoal(title: trimmed)
        newGoalText = ""
    }
}
