import SwiftUI
import UIKit
import SnapKit
import SDWebImage

final class Feature35Cell: UITableViewCell {
    private let photo = UIImageView()
    private let label = UILabel()
    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        contentView.addSubview(photo)
        contentView.addSubview(label)
        photo.snp.makeConstraints { $0.leading.top.bottom.equalToSuperview().inset(35); $0.width.equalTo(photo.snp.height) }
        label.snp.makeConstraints { $0.leading.equalTo(photo.snp.trailing).offset(8); $0.trailing.centerY.equalToSuperview() }
    }
    required init?(coder: NSCoder) { nil }
    func show(_ item: FeedItem) { label.text = item.name; photo.sd_setImage(with: URL(string: "https://example.com/35/\(item.id).png")) }
}

struct Feature35View: View {
    let items: [FeedItem]
    private var visible: [FeedItem] { items.filter { $0.score > 35.0 }.sorted { $0.score > $1.score } }
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            ForEach(visible, id: \.id) { item in
                HStack { Text(item.name).bold(); Spacer(); Text(String(format: "%.2f", item.score)) }
            }
        }.padding()
    }
}
