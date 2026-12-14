FROM python:3.12-slim

WORKDIR /app

COPY backend_py/requirements.txt ./backend_py/requirements.txt
RUN pip install --no-cache-dir -r backend_py/requirements.txt

COPY backend_py ./backend_py
COPY public ./public

ENV PORT=3000
EXPOSE 3000

CMD ["sh", "-c", "python -m uvicorn main:app --app-dir backend_py --host 0.0.0.0 --port ${PORT:-3000}"]
