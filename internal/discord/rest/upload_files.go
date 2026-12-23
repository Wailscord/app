package rest

import (
	"context"
	"io"
	"mime"
	"path"
	"strconv"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) UploadFiles(ctx context.Context, channel snowflake.ID, files []AttachmentFile, source io.Reader, check func() error) ([]Attachment, error) {
	if _, _, ok := AttachmentSizes(files, source != nil); !ok || channel == 0 {
		return nil, errClipShare
	}
	out := make([]Attachment, len(files))
	for i := range files {
		out[i].ID = strconv.Itoa(i)
		if err := c.uploadOrdinary(ctx, channel, &out[i], &files[i], source, check); err != nil {
			return nil, err
		}
	}
	return out, nil
}

type fileUploader interface {
	PutSignedFile(context.Context, string, io.Reader, int64) error
}

func (c *Client) uploadOrdinary(ctx context.Context, channel snowflake.ID, a *Attachment, file *AttachmentFile, source io.Reader, check func() error) error {
	if ctx.Err() != nil || check() != nil {
		return errClipShare
	}
	a.Filename, a.Description, a.IsSpoiler = file.Name, file.Description, file.Spoiler
	a.OriginalContentType = file.ContentType
	if a.OriginalContentType == "" {
		a.OriginalContentType = mime.TypeByExtension(path.Ext(file.Name))
	}
	size := int64(max(file.Size, len(file.Data)))
	slot, err := c.createUpload(ctx, channel, UploadFile{
		Filename: file.Name, FileSize: size, OriginalContentType: a.OriginalContentType,
	}, call{omitTrace: true})
	if err != nil {
		return clipRequestError(err)
	}
	if !validUploadFilename(slot.UploadFilename) || ctx.Err() != nil || check() != nil {
		return errClipShare
	}
	if source != nil {
		put, ok := c.d.(fileUploader)
		if !ok || put.PutSignedFile(ctx, slot.UploadURL, source, size) != nil {
			return errClipShare
		}
	} else {
		put, ok := c.d.(interface {
			PutActivityMoment(context.Context, string, []byte) error
		})
		if !ok || put.PutActivityMoment(ctx, slot.UploadURL, file.Data) != nil {
			return errClipShare
		}
	}
	if ctx.Err() != nil || check() != nil {
		return errClipShare
	}
	a.UploadedFilename = slot.UploadFilename
	return nil
}
