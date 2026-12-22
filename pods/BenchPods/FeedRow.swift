import SwiftUI

struct FeedRow: View {
    let item: FeedItem
    var body: some View { Text(item.name) }
}
