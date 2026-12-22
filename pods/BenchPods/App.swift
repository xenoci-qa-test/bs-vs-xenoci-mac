import SwiftUI
import Alamofire
import Lottie

@main
struct BenchPodsApp: App {
    var body: some Scene { WindowGroup { FeedView() } }
}

struct FeedView: View {
    @State private var items = Feed.sample
    var body: some View {
        List(items, id: \.id) { FeedRow(item: $0) }
            .navigationTitle(Greeting.title)
    }
}
