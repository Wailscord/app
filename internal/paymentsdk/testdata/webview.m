#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

@interface Scheme : NSObject <WKURLSchemeHandler, WKScriptMessageHandler>
@end

@implementation Scheme
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
    NSString *path = task.request.URL.path;
    printf("app %s\n", path.UTF8String);
    NSString *type = [path isEqualToString:@"/"] ? @"text/html" : @"text/plain";
    NSString *page = [NSString stringWithFormat:
        @"<body><script>let left=2;onmessage=()=>{if(--left)return;"
        @"fetch('/from-app').catch(()=>{}).then(()=>webkit.messageHandlers.done.postMessage(0))};"
        @"const f=document.createElement('iframe');f.src='%s';document.body.append(f)</script></body>", NSProcessInfo.processInfo.arguments[1].UTF8String];
    [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:task.request.URL statusCode:200 HTTPVersion:nil
        headerFields:@{@"Content-Type": type, @"Access-Control-Allow-Origin": @"*"}]];
    [task didReceiveData:[page dataUsingEncoding:NSUTF8StringEncoding]];
    [task didFinish];
}
- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message { exit(0); }
@end

int main(void) {
    @autoreleasepool {
        [NSApplication.sharedApplication setActivationPolicy:NSApplicationActivationPolicyProhibited];
        setvbuf(stdout, NULL, _IONBF, 0);
        Scheme *scheme = [Scheme new];
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [config setURLSchemeHandler:scheme forURLScheme:@"wails"];
        [config.userContentController addScriptMessageHandler:scheme name:@"done"];
        __block WKWebView *view;
        NSURL *folder = [NSURL fileURLWithPath:NSTemporaryDirectory()];
        [[WKContentRuleListStore storeWithURL:folder] compileContentRuleListForIdentifier:@"lease"
            encodedContentRuleList:NSProcessInfo.processInfo.arguments[2] completionHandler:^(WKContentRuleList *rules, NSError *error) {
                if (!rules) { fprintf(stderr, "%s\n", error.description.UTF8String); exit(1); }
                [config.userContentController addContentRuleList:rules];
                view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 400, 300) configuration:config];
                [view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"wails://localhost/"]]];
            }];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ fputs("timed out\n", stderr); exit(2); });
        [NSApp run];
    }
}
