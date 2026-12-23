#import <AppKit/AppKit.h>
#include <stdbool.h>
#include <stdint.h>

bool wailscordGameURLRegistered(const char *target) {
    @autoreleasepool {
        NSString *text = [NSString stringWithUTF8String:target];
        NSURL *url = text ? [NSURL URLWithString:text] : nil;
        return url && [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:url] != nil;
    }
}

bool wailscordOpenGameURL(const char *target) {
    @autoreleasepool {
        NSString *text = [NSString stringWithUTF8String:target];
        NSURL *url = text ? [NSURL URLWithString:text] : nil;
        return url && [NSWorkspace.sharedWorkspace openURL:url];
    }
}
