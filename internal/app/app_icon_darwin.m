#import <AppKit/AppKit.h>
#include <stddef.h>

void wailscordSetAppIcon(const void *icon, size_t length) {
    @autoreleasepool {
        NSData *data = length == 0 ? nil : [NSData dataWithBytes:icon length:length];
        dispatch_async(dispatch_get_main_queue(), ^{
            NSImage *image = data == nil ? nil : [[NSImage alloc] initWithData:data];
            NSApplication.sharedApplication.applicationIconImage = image;
#if !__has_feature(objc_arc)
            [image release];
#endif
        });
    }
}
