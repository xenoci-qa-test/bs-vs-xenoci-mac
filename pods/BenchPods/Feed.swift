import Foundation
import RxSwift
import SwiftyJSON

struct FeedItem { let id: Int; let name: String; let score: Double }

enum Feed {
    static let sample = (0..<50).map { FeedItem(id: $0, name: "Item \($0)", score: Double($0) * 1.5) }
    static func decode(_ data: Data) -> [FeedItem] {
        (try? JSON(data: data))?.arrayValue.map { FeedItem(id: $0["id"].intValue, name: $0["name"].stringValue, score: $0["score"].doubleValue) } ?? []
    }
    static func total(_ items: [FeedItem]) -> Single<Double> { Single.just(items.reduce(0) { $0 + $1.score }) }
}
