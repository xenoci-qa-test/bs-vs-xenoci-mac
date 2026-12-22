import XCTest
@testable import BenchPods

final class FeedTests: XCTestCase {
    func testDecode() { XCTAssertEqual(Feed.decode(Data(#"[{"id":1,"name":"a","score":2}]"#.utf8)).first?.name, "a") }
    func testSample() { XCTAssertEqual(Feed.sample.count, 50) }
}
