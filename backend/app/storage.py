from io import BytesIO
from uuid import uuid4

from fastapi import HTTPException, UploadFile
import pillow_avif
from PIL import Image, ImageOps, UnidentifiedImageError

from backend.app.config import settings

MAX_IMAGE_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
ORIGINAL_IMAGE_FORMATS = {
    "jpeg": ("image/jpeg", ".jpg"),
    "png": ("image/png", ".png"),
    "webp": ("image/webp", ".webp"),
    "avif": ("image/avif", ".avif"),
}


async def read_upload(file: UploadFile) -> tuple[bytes, str, str, int | None, int | None]:
    data = await file.read(settings.max_upload_bytes + 1)
    if not data:
        raise HTTPException(status_code=400, detail="Choose an image to upload.")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image uploads must be 8 MB or smaller.")

    try:
        with Image.open(BytesIO(data)) as image:
            image_format = (image.format or "").lower()
            if image_format not in {"jpeg", "png", "webp", "avif"}:
                raise HTTPException(status_code=415, detail="Upload a JPEG, PNG, WebP or AVIF image.")
            image.verify()
        with Image.open(BytesIO(data)) as image:
            image_format = (image.format or "").lower()
            width, height = image.size
            image = ImageOps.exif_transpose(image)
            image.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
            if image.mode not in {"RGB", "RGBA"}:
                image = image.convert("RGBA" if "transparency" in image.info else "RGB")
            output = BytesIO()
            image.save(output, format="WEBP", quality=82, method=6)
            optimized = output.getvalue()
            if len(optimized) < len(data):
                return optimized, "image/webp", ".webp", width, height
            mime_type, extension = ORIGINAL_IMAGE_FORMATS[image_format]
            return data, mime_type, extension, width, height
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise HTTPException(
            status_code=415,
            detail="The uploaded file is not a supported, readable image.",
        ) from error


def safe_stored_name(extension: str) -> str:
    return f"{uuid4()}{extension}"

